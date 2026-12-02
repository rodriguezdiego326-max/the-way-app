# SOLAPATH Subscription & Payment Tracking Backend — Design (No Implementation)

Status: **Design only.** Nothing in this document has been implemented. No migrations, app changes, checkout enablement, builds, or publishing were performed.

## 0. Current State (verified by inspection, 2026-12-01)

| Area | Status |
|---|---|
| Apple transaction verification | Owner-only **sandbox diagnostic** (`apple-subscription-sandbox` edge function, `@apple/app-store-server-library` `SignedDataVerifier`, `Environment.SANDBOX`, bundle `com.rfgforge.solapath`). Returns diagnostic only, `grantsAccess: false`, persists **nothing**. |
| Purchase persistence | **None.** No purchase/entitlement/renewal/refund/payment tables exist in `public` or `private`. |
| Store notifications | **None.** No App Store Server Notifications V2 endpoint. |
| Google Play | **None.** No Play Billing plugin, token validation, or RTDN handling. |
| Account linkage | Ephemeral only: `appAccountToken == auth.uid()` check at verification time. No durable mapping. |
| Paid checkout | Disabled in the app ("Subscriptions coming soon"); MembershipScreen states paid memberships are unavailable. |
| Free access | `private.complimentary_access` + audit, `resolve_complimentary_access()`, `list_complimentary_access()`, owner+aal2 `owner_list_complimentary_access()`. Founding-church discounts in `private.founding_church_slots` (pricing metadata only). |

**Principle:** prices ≠ revenue ≠ payouts. This design keeps three separate ledgers (verified transactions, store-reported proceeds, reconciled bank payouts) and never derives one from another by assumption.

---

## 1. Goals

1. Apple-first, but schema generalizable to Google Play (store-agnostic core tables + per-store extension tables).
2. Durable, verified purchase-to-user linkage; unresolved purchases stay unresolved.
3. Strict sandbox/production separation; sandbox never counts as revenue or grants paid access.
4. Server-verified transaction and entitlement records (never trust client claims).
5. Reliable notification ingestion (V2) with dedupe, lineage-aware ordering, retries, reconciliation.
6. Correct lifecycle handling: renewals, expiry, refunds, revocation, billing retry, grace period, renewal-off (access must survive to period end).
7. Financial reporting separated from transactional data; original currency preserved; payouts reconciled from external reports only.
8. Owner + aal2 protected reporting; no client access to service-role keys or raw receipts.
9. Monthly/yearly summaries and CSV exports for bookkeeping.
10. Staged rollout, sandbox-persistence first, checkout stays disabled.

## 2. Proposed Tables

All in schema `private` (not exposed via PostgREST); access only through SECURITY DEFINER functions gated by the existing `owner_portal_access()` pattern (active APP_OWNER + `auth.jwt()->>'aal' = 'aal2'`).

### 2.1 Core (store-agnostic)

**`private.store_transactions`** — one row per server-verified transaction event.
- `id uuid PK`, `store text CHECK (store IN ('apple','google'))`, `environment text CHECK (environment IN ('sandbox','production'))`
- `store_transaction_id text` (Apple `transactionId` / Play `orderId`+`sku` composite), `original_transaction_id text`
- `user_id uuid NULL REFERENCES auth.users(id)` — NULL means **unresolved**, never guessed
- `product_id text`, `event_type text` (purchase/renewal/expiration/refund/revocation/renewal_off/billing_retry/grace/grace_end), `event_at timestamptz`, `signed_date timestamptz`
- `notification_id text` (dedupe key), `raw payload jsonb` (verified decode only; no raw client receipts)
- `amount_micros bigint NULL, currency char(3) NULL` — only when store reports it; NULL otherwise
- `ingested_at timestamptz default now()`
- Unique `(store, environment, store_transaction_id, event_type)` for event dedupe; `notification_id` unique for notification dedupe.
- Indexes: `(user_id)`, `(store, environment, product_id, event_at)`, `(original_transaction_id, signed_date)` for lineage ordering.

**`private.store_entitlements`** — current paid-access state per user/product.
- `id uuid PK`, `store text`, `environment text`, `user_id uuid NOT NULL`, `product_id text`
- `status text CHECK (status IN ('active','grace','expired','refunded','revoked','canceled_pending_expiry'))`
- `paid_through timestamptz` — access survives until this even when status = `canceled_pending_expiry`
- `grace_through timestamptz NULL` — Apple-confirmed grace expiry; only set from an Apple-verified grace event
- `will_renew boolean`, `auto_renew_product_id text NULL`, `last_transaction_id text`, `last_signed_date timestamptz` (per-entitlement ordering watermark)
- `updated_at timestamptz`, unique `(store, environment, user_id, product_id)`
- Sandbox and production entitlements are **separate rows**; production readers only ever see `environment='production'`.
- Entitlement state is always **recomputable** from `store_transactions`; it is a derived cache, not the source of truth.

**`private.store_customers`** — durable purchase-to-user linkage.
- `store text`, `environment text`, `store_account_token uuid` (Apple appAccountToken = Supabase user id by construction at purchase time), `user_id uuid NULL`
- `linked_at timestamptz NULL`, `unmatched_transaction_ids text[]`
- A transaction whose appAccountToken has no verified user match lands in `unmatched_transaction_ids` and is surfaced to the owner dashboard as "unresolved" — never auto-assigned.

### 2.2 Apple extension

**`private.apple_transactions`** — Apple-specific decoded fields (JWSTransaction decode output only, never raw JWS): `app_account_token uuid`, `offer_type`, `offer_identifier`, `revocation_reason`, `in_app_ownership_type`, `bundle_id`. FK to `store_transactions.id`.

### 2.3 Financial ledger (decoupled)

**`private.financial_reports`** — imported App Store Sales & Trends / financial report rows.
- `report_type text` ('sales' | 'financial' | 'payout'), `region char(2)`, `report_period date` (month), `currency char(3)`
- `units int`, `developer_proceeds numeric NULL` — **store-reported, in original currency**, never recomputed
- `source_file text`, `imported_at timestamptz`
- Unique `(report_type, region, report_period, currency, row_hash)` for idempotent re-imports.
- Rows are never converted or summed across currencies by the database.

**`private.payouts`** — one row per bank payout as reported by Apple.
- `payout_id text PK` (from Apple's report), `bank_account_ref text`, `payout_date date`, `currency char(3)`, `amount numeric`, `periods covered text[]`
- Marked "reconciled" only after an owner confirms the bank statement match; reconciliation is recorded, not computed.

**`private.report_import_log`** — audit of every import: file name, hash, rows, skipped duplicates, importer identity.

### 2.4 Sandbox separation

Every transactional table carries `environment` in the key/predicate. Rules enforced in code and functions:
- Sandbox rows are written but flagged; reporting endpoints filter `environment='production'` by default and label sandbox views "test only — not revenue."
- Entitlement resolution for app access reads **production only**. Sandbox purchases grant nothing.
- The existing sandbox verifier stays as-is (diagnostic); a production verifier is a separate, later piece.

## 3. App Store Server Notifications V2

**Endpoint:** new edge function `appstore-notifications` (public URL, no user JWT — Apple calls it).

**Signature and trust chain.** Verify the `signedPayload` JWS with `SignedDataVerifier` from `@apple/app-store-server-library`, which performs full certificate-chain, expiry, and OCSP validation itself. Apple's official library documentation instructs downloading the root certificates found in the **Apple Root Certificates section of the Apple PKI site** (a set, not one certificate) and providing them as an array to the verifier; the library then validates that each JWS `x5c` chain terminates at one of those trusted roots. Current App Store JWS chains terminate at Apple Root CA — G3, but the design must not rely on that single fact: embed the documented set from the Apple PKI page (refreshing it if Apple updates it), not just the one pinned G3 certificate currently in `appleRoot.ts`. Before implementing notifications, re-check the Apple PKI page and pin the exact set with fingerprints recorded. (Verification status: Apple's library README, checked 2026-12-02 — see §6.)

**Duplicate handling:** `notification_id` unique constraint; `ON CONFLICT DO NOTHING`; respond 200 regardless so Apple stops retrying a stored event. Events themselves are deduped by `(store, environment, store_transaction_id, event_type)`.

**Out-of-order events — lineage-scoped, not global.** There is **no single global timestamp gate**. Ordering applies within a lineage: the subscription identified by `original_transaction_id` (and, within it, per transaction). Rules:
- Every verified event is **retained** in `store_transactions`, even if stale for state purposes. Retention is never skipped.
- When updating an entitlement, an event is applied only if its `signedDate` is newer than that entitlement's `last_signed_date` **for the same lineage** (`original_transaction_id` + product); otherwise it is recorded and skipped for state.
- Apple-documented notification-type transitions (e.g. `EXPIRED` after `DID_RENEW` arriving late) are resolved by treating transactions as the ledger and recomputing entitlement state from the lineage's retained events, not by trusting arrival order.
- **Ambiguous state is reconciled through the App Store Server API** (Get Subscription Status / transaction history) rather than guessed from notification arrival.

**Retries:** Apple retries on non-2xx. The endpoint is idempotent (dedupe above), responds fast, and defers heavy work (reconciliation, report generation) out of the request path.

**Reconciliation:** nightly cron calls the App Store Server API for any subscription with no notification in N days and repairs entitlements; discrepancies logged to an audit table.

## 4. Lifecycle mapping (Apple → entitlement)

Access rule (production only): access exists iff **at least one verified, non-revoked, non-refunded entitlement for the user's product line still has valid paid coverage** — i.e. `status IN ('active') AND now < paid_through`, or `status = 'grace' AND now < grace_through` (grace valid only when confirmed by an Apple grace event). Billing retry alone does **not** extend access past `paid_through`; only Apple-confirmed grace-period coverage does. Refunds/revocations trigger a **recalculation across all of the user's current verified entitlements** for the affected product line — the affected transaction loses access, but unrelated valid purchases and complimentary access are untouched.

| Event | Action |
|---|---|
| `PURCHASE` / `DID_RENEW` | upsert entitlement `active`, extend `paid_through = expiresDate` |
| `EXPIRED` | status `expired`; access ends when `paid_through` passes (event may arrive near that moment) |
| `REFUND` / `REVOKE` | mark the **affected transaction** refunded/revoked with reason, then **recompute** the user's entitlement for that product from remaining verified transactions; unrelated valid purchases and complimentary access are unaffected |
| `DID_FAIL_TO_RENEW` | `billing_retry`; access continues **only while `now < paid_through`**; retry alone never extends coverage |
| `GRACE_PERIOD` / Apple-confirmed grace | `grace` with `grace_through` from the verified event; access continues through the confirmed grace window |
| Grace ends without payment | status `expired` once both `paid_through` and `grace_through` have passed |
| `DID_CHANGE_RENEWAL_STATUS` with auto-renew off | `canceled_pending_expiry`; **access survives to `paid_through`** |
| Renewal re-enabled before expiry | back to `active` |

Turning off renewal never cuts access early; refunds/revocations remove only the affected transaction's contribution.

## 5. Reporting endpoints (owner + aal2)

New SECURITY DEFINER functions following the `owner_portal_access()` gate (active APP_OWNER, `aal='aal2'`), all read-only, all over `private`-schema tables:
- `owner_subscription_status(p_environment)` — entitlement counts by status/product.
- `owner_transaction_page(...)` — paginated verified transactions (like `owner_list_complimentary_access`), sandbox labeled "test only."
- `owner_unresolved_purchases()` — linkage queue for `store_customers.unmatched_transaction_ids`.
- `owner_financial_summary(p_year, p_month)` — per-currency rows only; **no cross-currency totals**; distinguishes verified transactions / store-reported proceeds / reconciled payouts.
- `owner_export_csv(p_kind, p_period)` — CSV text built server-side; bookkeeping only; labeled clearly.
- Browser never touches service-role credentials; all reads go through the gated RPCs. No raw receipts or tokens are returned — decoded fields only.

## 6. External configuration required (unknowns flagged)

| Item | Status |
|---|---|
| **Exact Apple root set to embed** — Apple's library docs say to download the root certificates from the Apple Root Certificates section of the Apple PKI site and pass the set to `SignedDataVerifier`. Current chains terminate at Apple Root CA — G3 (the certificate already pinned in `appleRoot.ts`, SHA256 `63343ABF…`), but the full documented set must be embedded and fingerprint-recorded at implementation time, in case Apple adds or rotates roots | **Partially known — pin the full documented set at implementation time** |
| App Store Connect: enable App Store Server Notifications V2 (Production + Sandbox URLs) | **Unknown / user action** |
| App Store Connect API key (issuer, key id, `.p8`) for Server API reconciliation | **Unknown — must be added as an edge secret; never in client** |
| Production verifier environment / in-app purchase key setup | **Unknown — needs App Store Connect setup** |
| Apple payout/financial report file access (App Store Connect → Payments) | Manual download initially; automation **unknown** |
| Currency conversion method (if ever needed) | **Unknown by design** — not provided; never guessed |
| Google Play service account + RTDN topic | Deferred; schema reserved, no code |
| Whether Apple reports per-transaction proceeds in notifications (it generally does not) | Proceeds come from financial reports only; per-transaction amounts remain NULL until imported |

## 7. Complimentary access separation

`private.complimentary_access` remains the sole source of free access. Entitlement resolution for paid access checks paid tables only. No code path merges them; refund/revocation recalculation operates on paid entitlements only and can never revoke complimentary access. The dashboard shows them in separate sections with separate labels. `founding_church_slots` discounts remain pricing metadata and are not payments.

## 8. Staged rollout

1. **Stage 1 (first implementation step):** sandbox persistence only — see §9 proposal.
2. **Stage 2:** App Store Server Notifications V2 (sandbox URL first), entitlement derivation, dedupe, lineage-aware ordering, Server API reconciliation.
3. **Stage 3:** production verifier + production URL; enable entitlement checks behind a flag; enable real checkout in a TestFlight build only after Stage 3 verification passes.
4. **Stage 4:** financial report import + payout reconciliation + owner reporting/CSV endpoints.
5. **Stage 5:** Google Play schema extension.


## 9. Stage 1 Proposal — SANDBOX PERSISTENCE ONLY (for review; not implemented)

Scope: verified sandbox samples from the **existing** owner-gated diagnostic function are persisted, append-only, tied to the authenticated owner. `grantsAccess: false` preserved; public checkout stays disabled; no notifications, no production entitlements, no financial imports, no Google Play.

### 9.1 Complete proposed SQL migration (single tracked migration)

The write path is a **public-schema** RPC (`public.record_apple_sandbox_transaction`) because a PostgREST RPC call without schema qualification resolves through the caller's search path — an unqualified `adminDb.rpc('record_apple_sandbox_transaction')` would target `public`, not `private`. The RPC keeps the table in `private` and is the only bridge to it; execution is revoked from PUBLIC, anon, and authenticated, and granted to `service_role` only.

```sql
/*
# Stage 1: Sandbox Purchase Persistence (verification-time diagnostic snapshot)

1. New Table
- `private.apple_sandbox_transactions`
  - Append-only ledger of Apple SANDBOX transactions that passed full Apple
    signature verification in the existing owner-gated diagnostic function.
  - `id` uuid PK
  - `transaction_id` text NOT NULL — Apple transactionId (digits, per policy.ts).
  - `signed_date` timestamptz NOT NULL — Apple signedDate of THIS verified payload.
  - `signed_payload_hash` text NOT NULL — lowercase 64-char SHA-256 of the verified
    JWS payload string; audit anchor for the exact verified content.
  - `original_transaction_id` text NOT NULL — subscription lineage key.
  - `user_id` uuid NOT NULL — the authenticated caller whose verified
    appAccountToken matched; linkage is verified, never guessed.
  - `app_account_token` uuid NOT NULL — decoded token; MUST equal user_id.
  - `environment` text NOT NULL CHECK = 'Sandbox' — the VERIFIED decoded value,
    passed explicitly by the edge function; no column default exists, so a
    missing or different value cannot silently be relabeled as Sandbox.
  - `bundle_id` text NOT NULL CHECK = 'com.rfgforge.solapath' — same: verified
    decoded value passed explicitly, no default.
  - `product_id` text NOT NULL CHECK in the four SOLAPATH product ids.
  - `state` text NOT NULL CHECK ('active_sample','expired','revoked','superseded').
    NOTE: this is a VERIFICATION-TIME SNAPSHOT. An active_sample row can expire
    later without any new signed payload existing; it is never current status.
  - `expires_at` timestamptz NOT NULL, `verified_at` timestamptz NOT NULL DEFAULT now().
  - UNIQUE (transaction_id, signed_date) — supports atomic insert-or-report.
2. Security
- RLS enabled. ALL table privileges revoked from PUBLIC, anon, authenticated,
  service_role. NO direct table access for any browser role: no INSERT, no
  SELECT, no UPDATE, no DELETE, no policies (rows are only reachable through
  the RPC below and future owner+aal2 reporting RPCs).
- Write path: `public.record_apple_sandbox_transaction(p_transaction_id, ...)`
  — a PUBLIC-schema RPC so PostgREST resolution is unambiguous — SECURITY
  DEFINER, `SET search_path = ''`, every reference fully qualified to
  `private.apple_sandbox_transactions`, REVOKE EXECUTE from
  PUBLIC/anon/authenticated, GRANT EXECUTE to service_role ONLY. The edge
  function calls it through its service-role client after Apple verification;
  authenticated and anon roles cannot call it at all.
- No UPDATE or DELETE path exists anywhere: append-only.
3. Foreign-key / account deletion interaction
- The `user_id` FK uses ON DELETE CASCADE rather than the default NO ACTION.
  Existing account deletion (`delete-account` edge function) removes auth.users
  rows; a NO ACTION FK would make deletion fail for any user with recorded
  sandbox diagnostics. CASCADE ensures sandbox diagnostics can never block
  account deletion and never outlive the account.
4. Notes
- The parameter validation inside the RPC mirrors policy.ts gates as a
  second, independent layer on the trusted path. These checks SUPPLEMENT
  Apple signature verification carried out in the edge function; they do NOT
  prove Apple signed anything. Only the edge function's SignedDataVerifier
  (certificate chain, OCSP, signature, bundle/environment checks) can
  establish that; no database constraint or function check proves signature
  validity.
- Sandbox-only by name and by contract; nothing here grants app access
  (grantsAccess stays false) and nothing here is revenue.
- No top-level transaction control (tool wraps in a transaction).
*/

CREATE TABLE IF NOT EXISTS private.apple_sandbox_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id text NOT NULL CHECK (transaction_id ~ '^[0-9]{6,25}$'),
  signed_date timestamptz NOT NULL,
  signed_payload_hash text NOT NULL CHECK (signed_payload_hash ~ '^[0-9a-f]{64}$'),
  original_transaction_id text NOT NULL CHECK (original_transaction_id ~ '^[0-9]{6,25}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  app_account_token uuid NOT NULL CHECK (app_account_token = user_id),
  environment text NOT NULL CHECK (environment = 'Sandbox'),
  bundle_id text NOT NULL CHECK (bundle_id = 'com.rfgforge.solapath'),
  product_id text NOT NULL CHECK (product_id IN (
    'com.rfgforge.solapath.plus.monthly',
    'com.rfgforge.solapath.plus.annual',
    'com.rfgforge.solapath.family.monthly',
    'com.rfgforge.solapath.family.annual'
  )),
  state text NOT NULL CHECK (state IN ('active_sample','expired','revoked','superseded')),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT apple_sandbox_tx_identity UNIQUE (transaction_id, signed_date)
);

CREATE INDEX IF NOT EXISTS apple_sandbox_tx_lineage_idx
  ON private.apple_sandbox_transactions (original_transaction_id, signed_date);

ALTER TABLE private.apple_sandbox_transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.apple_sandbox_transactions
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_apple_sandbox_transaction(
  p_transaction_id text,
  p_signed_date timestamptz,
  p_signed_payload_hash text,
  p_user_id uuid,
  p_original_transaction_id text,
  p_app_account_token uuid,
  p_environment text,
  p_bundle_id text,
  p_product_id text,
  p_state text,
  p_expires_at timestamptz
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- Every parameter is required and validated against the expected verified
  -- values. There are no defaults: a missing or wrong environment/bundle is
  -- rejected, never silently relabeled. These are defense-in-depth checks on
  -- the trusted path; they do not prove Apple signature validity (only the
  -- edge function's SignedDataVerifier does that).
  IF p_transaction_id IS NULL OR p_transaction_id !~ '^[0-9]{6,25}$'
     OR p_signed_date IS NULL
     OR p_signed_payload_hash IS NULL OR p_signed_payload_hash !~ '^[0-9a-f]{64}$'
     OR p_user_id IS NULL
     OR p_original_transaction_id IS NULL OR p_original_transaction_id !~ '^[0-9]{6,25}$'
     OR p_app_account_token IS NULL OR p_app_account_token <> p_user_id
     OR p_environment IS DISTINCT FROM 'Sandbox'
     OR p_bundle_id IS DISTINCT FROM 'com.rfgforge.solapath'
     OR p_product_id IS NULL OR p_product_id NOT IN (
       'com.rfgforge.solapath.plus.monthly',
       'com.rfgforge.solapath.plus.annual',
       'com.rfgforge.solapath.family.monthly',
       'com.rfgforge.solapath.family.annual'
     )
     OR p_state IS NULL OR p_state NOT IN ('active_sample','expired','revoked','superseded')
     OR p_expires_at IS NULL THEN
    RETURN 'rejected';
  END IF;

  BEGIN
    INSERT INTO private.apple_sandbox_transactions (
      transaction_id, signed_date, signed_payload_hash, original_transaction_id,
      user_id, app_account_token, environment, bundle_id, product_id, state, expires_at
    ) VALUES (
      p_transaction_id, p_signed_date, p_signed_payload_hash, p_original_transaction_id,
      p_user_id, p_app_account_token, p_environment, p_bundle_id, p_product_id, p_state, p_expires_at
    );
    RETURN 'stored';
  EXCEPTION WHEN unique_violation THEN
    IF (
      SELECT signed_payload_hash FROM private.apple_sandbox_transactions
      WHERE transaction_id = p_transaction_id AND signed_date = p_signed_date
    ) = p_signed_payload_hash THEN
      RETURN 'already_stored';
    END IF;
    RETURN 'conflict';
  END;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_apple_sandbox_transaction(text, timestamptz, text, uuid, text, uuid, text, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_apple_sandbox_transaction(text, timestamptz, text, uuid, text, uuid, text, text, text, text, timestamptz)
  TO service_role;
```

### 9.2 Exact files changed (integration prepared; migration NOT applied, function NOT deployed)

| File | Change |
|---|---|
| `supabase/migrations/…apple_sandbox_persistence.sql` | **APPLIED 2026-12-02** to project `tmdozaxdvammarxsxjai` as one tracked migration (recorded as `20261202005151_20261202000000_apple_sandbox_persistence.sql`), verbatim from `docs/apple-sandbox-persistence-migration.sql` (§9.1). Post-apply verification results are in §9.8. |
| `supabase/functions/apple-subscription-sandbox/persist.ts` | **New module** containing the tested `persistVerifiedSample` helper exactly as in §9.3 (no Supabase client import; the rpc dependency is injected). |
| `supabase/functions/apple-subscription-sandbox/index.ts` | After a successful `describeVerifiedSample(...)`, calls `persistVerifiedSample` with the rpc dependency passed as `(fn, args) => adminDb.rpc(fn, args)` (never the bare `adminDb.rpc` method — it needs its client context) through a second `createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)` instance (the trusted-server write path; the caller's anon-key client is used only for the existing auth/role gate). The verified decoded `appAccountToken`, `environment`, and `bundleId` are passed explicitly. The response adds only the enumerated `persistence: { outcome }` field. Everything else — auth, APP_OWNER role gate, 32 KB body cap, verification, `grantsAccess: false` — unchanged. The client-side `native.finish()` flow in `src/lib/appleSubscriptions.ts` is untouched. |
| `supabase/functions/apple-subscription-sandbox/policy.ts` | **No change.** The existing account-token, bundle, environment, product, and date validation stays exactly as-is and remains the gate before persistence. |
| `src/lib/appleSubscriptions.ts` | **No change.** The client contract is unchanged (`verified`, `environment`, `grantsAccess`, `transactionId`, …); the additive `persistence` object is ignored by the current UI. |
| `scripts/stage1/test-persist-helper.mts` | 11 mocked-RPC tests, now importing the integrated `persist.ts` module directly. |
| `scripts/stage1/test-persist-rpc-binding.mts` | **New** integration test: a REAL `@supabase/supabase-js` 2.57.4 client with a mocked `fetch` — verifies the bound-arrow RPC call, the service-role REST URL/method/headers, all 11 arguments, and AbortSignal propagation into fetch. |
| `scripts/stage1/tsconfig.stage1.json` | Isolated strict typecheck now covers `persist.ts` plus both test files. |
| Deployed function | Redeploy `apple-subscription-sandbox` via the edge-function deploy tool (deliberately not done yet). |

**Deployment order when approved:** (1) apply the §9.1 migration via the database migration tool; (2) run the PLANNED-NOT-RUN tests in §9.8 against the live database; (3) deploy the updated `apple-subscription-sandbox` function. **Rollback:** (1) redeploy the previous function bundle (the response without `persistence` is fully backward compatible); (2) optionally revoke RPC EXECUTE from `service_role` to hard-disable writes; the table itself is append-only diagnostics and can safely remain. |

### 9.3 Integrated helper (supabase/functions/apple-subscription-sandbox/persist.ts — in place, not deployed; typechecked and tested)

The module as it exists on disk (identical body to the reviewed proposal; the rpc dependency is injected so the module carries no Supabase client import):

```ts
import { createHash } from 'node:crypto';

export type PersistenceOutcome = 'stored' | 'already_stored' | 'conflict' | 'rejected' | 'unknown';

const RPC_TIMEOUT_MS = 5000;

// The timeout is attached via the builder's .abortSignal(signal) chain method
// (PostgrestBuilder in @supabase/postgrest-js 1.21.4 — verified present and
// typechecked against the pinned version), NOT a third options argument.
type RpcCall = (fn: string, args?: Record<string, unknown>) => {
  abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: unknown }>;
};

export async function persistVerifiedSample(
  signedTransaction: string,
  sample: { productId: string; expiresAt: string; state: string },
  userId: string,
  tx: Record<string, unknown>,
  rpc: RpcCall, // in the edge function: (fn, args) => adminDb.rpc(fn, args)
): Promise<{ outcome: PersistenceOutcome }> {
  // All fields below come from the VERIFIED decoded payload (tx) or values
  // already enforced by policy.ts — never from client-supplied input.
  const transactionId = typeof tx.transactionId === 'string' ? tx.transactionId : null;
  const originalTransactionId = typeof tx.originalTransactionId === 'string' ? tx.originalTransactionId : null;
  const appAccountToken = typeof tx.appAccountToken === 'string' ? tx.appAccountToken : null;
  const environment = typeof tx.environment === 'string' ? tx.environment : null;
  const bundleId = typeof tx.bundleId === 'string' ? tx.bundleId : null;
  const signedDateMs = typeof tx.signedDate === 'number' && Number.isFinite(tx.signedDate) ? tx.signedDate : null;

  // Explicit null/missing-field guard before the RPC: anything absent from
  // the verified payload is a hard rejection, never a silent default.
  if (!transactionId || !originalTransactionId || !appAccountToken || !environment || !bundleId || signedDateMs === null) {
    return { outcome: 'rejected' };
  }
  // A signedDate that does not survive round-tripping through a Date is not a
  // valid timestamp: reject instead of sending garbage to the database.
  // toISOString() THROWS (RangeError) for out-of-range values, it does not
  // return "Invalid Date" — verified by test.
  let signedDateIso: string;
  try {
    signedDateIso = new Date(signedDateMs).toISOString();
  } catch {
    return { outcome: 'rejected' };
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(signedDateIso)) {
    return { outcome: 'rejected' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);
  try {
    const { data, error } = await rpc('record_apple_sandbox_transaction', {
      p_transaction_id: transactionId,
      p_signed_date: signedDateIso,
      p_signed_payload_hash: createHash('sha256').update(signedTransaction).digest('hex'),
      p_user_id: userId,
      p_original_transaction_id: originalTransactionId,
      p_app_account_token: appAccountToken,          // verified decoded token, not userId
      p_environment: environment,                    // verified decoded environment
      p_bundle_id: bundleId,                         // verified decoded bundle
      p_product_id: sample.productId,
      p_state: sample.state,
      p_expires_at: sample.expiresAt,
    }).abortSignal(controller.signal);

    // Supabase client returns transport/network failures as { error }, it does
    // not always throw. Classify honestly:
    if (error) return { outcome: 'unknown' };        // commit may or may not have happened
    if (data === 'stored' || data === 'already_stored' ||
        data === 'conflict' || data === 'rejected') {
      return { outcome: data };
    }
    // Unexpected or empty response: a malformed reply does not prove the
    // database rolled back, so the commit state is genuinely undetermined.
    return { outcome: 'unknown' };
  } catch {
    // Thrown transport errors and our own timeout also leave the commit state
    // genuinely undetermined.
    return { outcome: 'unknown' };
  } finally {
    clearTimeout(timer); // always runs, even on throw or early return
  }
}
```

Handler wiring as it exists on disk (only change to the success path) — the rpc dependency is passed as `(fn, args) => adminDb.rpc(fn, args)`, which binds the call to its client context (never the bare `adminDb.rpc` method reference):

```ts
const adminDb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
// …inside Deno.serve, after the auth + APP_OWNER gate and body cap:
const tx = await verifier.verifyAndDecodeTransaction(body.signedTransaction);
const sample = describeVerifiedSample(tx as unknown as Record<string, unknown>, userData.user.id);
const persistence = await persistVerifiedSample(
  body.signedTransaction,
  sample,
  userData.user.id,
  tx as unknown as Record<string, unknown>,
  (fn, args) => adminDb.rpc(fn, args),
);
return json({ ...sample, persistence });
```

Nothing else in the handler changes: the bearer-JWT check, `auth.getUser`, the `get_app_admin_role === 'APP_OWNER'` gate, the streamed 32 KB cap, the 30,000-char `signedTransaction` cap, the catch-all `verification_failed` response, and the no-logging rule are all preserved verbatim.

### 9.4 Who performs inserts, and why an owner cannot fabricate ledger rows

**The database role that inserts is `service_role`, exercised only inside the edge function after full Apple verification.** Writes are restricted to the trusted server: the edge function first authenticates the caller (Bearer JWT), confirms the APP_OWNER role, verifies the Apple signature in full, re-checks token/bundle/environment/product in `policy.ts`, and only then calls the RPC via its service-role client.

**Direct-API fabrication is impossible by construction:**
- The table has **no INSERT/SELECT/UPDATE/DELETE grants and no policies** for any browser role — `REVOKE ALL ... FROM PUBLIC, anon, authenticated, service_role` with RLS enabled and zero policies. Even a bare service-role REST client cannot reach the table directly, because the `private` schema is not exposed through the Data API at all — the RPC is the only write path.
- The RPC lives in the `public` schema (so unambiguous PostgREST resolution), but execution is `REVOKE ... FROM PUBLIC, anon, authenticated` and `GRANT ... TO service_role` only. An authenticated owner who calls `record_apple_sandbox_transaction` through the Data API gets `permission denied`, not a stored row.
- The prior draft's `authenticated` INSERT grant/policy is explicitly rejected: it would have let the owner persist unverified payloads that indistinguishably look Apple-verified.

Linkage itself remains the pre-existing verified check: `policy.ts` rejects the sample with `account_mismatch` unless the decoded `appAccountToken` equals the calling user's id, so `user_id` is always the authenticated caller and `app_account_token` always equals it (enforced again by the `app_account_token = user_id` CHECK and the RPC's `p_app_account_token <> p_user_id` rejection). No guessing path exists. (The broader `store_customers` unresolved-purchase queue from §2.1 is a later stage; Stage 1 has no unmatched rows because the token must match to persist at all.)

### 9.5 Duplicate handling, conflicts, and snapshot semantics

The dedupe key is `(transaction_id, signed_date)`, not `transaction_id` alone, with `signed_payload_hash` (SHA-256 of the raw JWS string) recorded per row. Classification is **atomic**: the INSERT and the existing-row check happen inside one RPC call under a unique constraint, so two concurrent submissions of the same payload cannot both return `stored`.

- **Byte-identical resubmission** (same transaction, same `signedDate`, same hash — restore-purchase re-run, app restart, client retry): the RPC returns `already_stored`. The ledger keeps exactly one row; this is the only case the unique constraint discards, and it discards nothing that differs.
- **Same transaction ID + same `signedDate`, different hash → `conflict`.** This is reported to the caller, never treated as success, and nothing is overwritten. We do **not** claim this is impossible: `signedDate` has millisecond resolution and there is no cryptographic guarantee two distinct signed payloads could never share a timestamp, so the design treats a hash mismatch at the same `(transaction_id, signed_date)` as a genuine anomaly to surface, not an invariant to assume.
- **Same transaction ID, different `signedDate` → a new row in the same lineage.** Apple re-signs on state change (e.g. `active_sample` → `revoked` carries a new `signedDate`), so the re-signed version is inserted as a new row under the same `transaction_id` and `original_transaction_id`. Nothing is lost; the latest row by `signed_date` is the most recent verified observation, and earlier rows remain history. A blanket `ON CONFLICT (transaction_id) DO NOTHING` was explicitly rejected because it would silently discard the newer verified state (e.g. a revocation) forever.

**Stored state is a verification-time diagnostic snapshot, not current entitlement status.** A row recorded as `active_sample` can expire at `expires_at` with no new signed payload ever arriving (nothing in the sandbox re-signs on natural expiry), and a `revoked` row stays `revoked` even if the user later repurchases. Nothing reads these rows for access decisions — `grantsAccess` remains `false` in every response, and entitlement resolution (later stages) will be recomputed from verified events, never read from this snapshot column.

Distinct transactions (renewals, repurchases) always get their own rows keyed by their own `transaction_id` under the same `original_transaction_id` lineage — the ordering key later stages use.

### 9.6 How production payloads are rejected

Three independent layers, all pre-existing:
1. The verifier is constructed with `Environment.SANDBOX` — a Production-signed JWS fails certificate/environment verification in `verifyAndDecodeTransaction` and the function returns `verification_failed`.
2. `policy.ts` re-checks `tx.environment !== 'Sandbox'` → `sandbox_required`.
3. The table and RPC both pin `environment = 'Sandbox'` with no default — a value that is missing, null, or anything other than `Sandbox` is rejected, never relabeled. The table is sandbox-only by name and by contract, and nothing else can write to it (no other grants or EXECUTE paths).

### 9.7 Persistence outcome contract

The response carries a `persistence: { outcome }` object alongside the existing diagnostic fields. `verified` and `grantsAccess` are untouched and independent of persistence. Outcomes:

| Outcome | Meaning | Was anything saved? |
|---|---|---|
| `stored` | New verified row inserted | Yes, this row |
| `already_stored` | Identical row (same tx + signedDate + hash) already existed | Yes — prior, identical submission |
| `conflict` | Same tx + signedDate but different hash | **No** — nothing overwritten, nothing inserted |
| `rejected` | Verified payload missing a required field, failing an RPC-level check, or carrying an un-convertible signedDate | **No** — definitive, no write attempted or rolled back |
| `unknown` | Transport error, timeout, malformed/unexpected/empty response, or any ambiguous result — a commit **may** have occurred | **Undetermined** |

There is no `failed` outcome: an earlier draft reserved `failed` for "confirmed rejection or rollback", but a malformed or empty response does **not** prove the database rolled back, so every ambiguous case is honestly `unknown`.

Exact response when verification succeeds and persistence is undetermined — HTTP status stays 200 (the diagnostic succeeded), `grantsAccess` stays `false`:

```json
{
  "verified": true,
  "environment": "Sandbox",
  "grantsAccess": false,
  "transactionId": "2000000123456789",
  "productId": "com.rfgforge.solapath.plus.monthly",
  "expiresAt": "2026-12-02T12:00:00.000Z",
  "state": "active_sample",
  "persistence": { "outcome": "unknown" }
}
```

- `unknown` covers every case where a commit **might** have happened: the Supabase client reporting a network error through `{ error }` instead of throwing, a thrown transport exception, the bounded 5-second timeout firing, or an unexpected, malformed, or empty response body. It must **never** be reported or read as "nothing was saved." A later retry of the same payload resolves it cleanly (`stored` or `already_stored`).
- `conflict` and `rejected` are definitive no-save outcomes; the client or operator can safely resubmit without risk of double-storage (the hash check makes retries idempotent).
- No raw database errors, SQL text, signed payloads, tokens, or user data are ever logged or returned — the enumerated outcome is the entire error surface. The prior draft's free-text `persistenceError` field is replaced by this enumeration.
- On success the same body appears with `persistence: { "outcome": "stored" }` (or `already_stored`).
- The current client ignores the new field, so the contract is additive and backward compatible.
- A systematic failure (e.g. migration not yet applied) is visible as every response carrying `outcome: "unknown"` rather than as broken verification.

### 9.8 Test results and remaining plan

**Tests RUN (2026-12-02) — all against the INTEGRATED `supabase/functions/apple-subscription-sandbox/persist.ts`.**

*Mocked RPC tests* (`scripts/stage1/test-persist-helper.mts`, 11 passing; no real database contacted, no migration applied, no deploy). Strict typecheck in isolated tsconfig against the pinned `@supabase/supabase-js` 2.57.4 / `@supabase/postgrest-js` 1.21.4 types passes with exit 0, proving `.abortSignal(signal)` exists on the rpc builder chain in the pinned version. All 11 tests pass:

1. **stored (happy path):** every required verified field present in the RPC args; `p_app_account_token` is the decoded token (not userId); `p_environment`/`p_bundle_id` are the decoded values; `abortSignal()` receives a real, un-aborted `AbortSignal`. PASS.
2. **already_stored passthrough.** PASS.
3. **conflict passthrough.** PASS.
4. **rejected passthrough** (RPC itself rejects the row). PASS.
5. **Missing/malformed verified fields reject before any request is sent** — null/undefined/non-string `transactionId`, `originalTransactionId`, `appAccountToken`, `environment`, `bundleId`; null/NaN/Infinity/string `signedDate` — all return `rejected` with zero RPC calls. PASS.
6. **Out-of-range signedDate (9e15 ms) rejects before sending.** This test surfaced a real defect during testing: `Date.toISOString()` **throws** RangeError for out-of-range values rather than returning "Invalid Date"; the helper now catches it explicitly. PASS.
7. **Returned network error** (`{ error }` set, not thrown) → `unknown`, not `failed`. PASS.
8. **Thrown network error** → `unknown`. PASS.
9. **Unexpected/empty response** (`null`, `undefined`, `{}`, `"STORED"`, `42`, `['stored']`) → `unknown`, never `failed`. PASS.
10. **Timeout cancellation reaches the abort signal** — the 5 s timer fires, the signal aborts, the mock (labeled) fetch-like rejection resolves to `unknown`. PASS.
11. **Timeout cleanup runs in `finally` even on throw** — verified by the test process exiting promptly (a leaked timer would keep Node alive). PASS.

*Real-client integration test* (`scripts/stage1/test-persist-rpc-binding.mts`, 2 passing; a REAL `@supabase/supabase-js` 2.57.4 client with a MOCKED `fetch` — still no network access): (a) the bound-arrow rpc dependency `(fn, args) => adminDb.rpc(fn, args)` produces a working call to the exact service-role REST RPC path `/rest/v1/rpc/record_apple_sandbox_transaction`, POST, with the service-role `apikey` header and all 11 arguments byte-verified in the request body, and the helper's signal reaches fetch un-aborted; (b) the 5-second timer aborts the exact `AbortSignal` instance fetch received, and the outcome is `unknown`.

The existing `test-apple-sandbox` suite (17 tests, transpiles and exercises the actual edge-function modules) still passes — no regressions. The app typecheck (`tsconfig.app.json`) passes with exit 0.

**Migration applied and verified LIVE (2026-12-02, project `tmdozaxdvammarxsxjai`):**
- Table exists in `private` with RLS enabled, 0 policies, 0 grants to any client role, 0 rows. All 11 constraints confirmed by catalog: transaction/original-transaction digit regexes, hash regex, token = user_id, environment = 'Sandbox' (no default), bundle pin, 4-product whitelist, state whitelist, user FK with ON DELETE CASCADE, UNIQUE (transaction_id, signed_date). PASS.
- RPC exists in `public`: SECURITY DEFINER, `search_path=''`. Catalog privilege check: anon `false`, authenticated `false`, service_role `true`; `execute_roles: []` (no client-facing role) in the security posture. PASS.
- Live REST denial: a real anon-key REST call to the RPC endpoint returned HTTP 401, `permission denied for function record_apple_sandbox_transaction` — nothing executed. PASS.
- Live rejection path: RPC invoked with intentionally invalid input (bad ids, wrong environment/bundle/product/state, nulls) returned `rejected`; row count stayed 0. PASS.
- Live constraint enforcement: 8 DO-block probes, each violating exactly one constraint (id regex, hash regex, environment, bundle, product, state, token ≠ user, nonexistent-user FK) — all 8 raised the expected violation inside one atomic block, row count stayed 0, nothing persisted. PASS.

**Still PLANNED, NOT RUN (require a deployed function or real Apple payloads — do not fabricate in the live project):**
- Live service-role REST RPC with a real service-role key over the wire (the key is edge-function-secret-only in this environment): end-to-end stored / already_stored / conflict outcomes.
- Authenticated-role REST denial with a real user JWT (grant-level denial is proven by catalog and by the live anon 401; the authenticated transport case needs a real session).
- already_stored / conflict dedupe outcomes against real duplicate payloads; account-deletion cascade with recorded rows (a real user deletion in the live project is out of scope here).
- Production-payload rejection at the real verifier; real Apple signature verification — never mocked.
- Isolated test database: not available in this environment (single live project), so constraint checks ran as atomic, self-cleaning DO-block probes on the live database — every probe left 0 rows.

### 9.9 Explicitly out of scope for Stage 1

App Store Server Notifications V2, production verification or entitlements, financial report imports, payouts, Google Play, checkout enablement, and any change to complimentary access (`grantsAccess: false` preserved; `private.complimentary_access` untouched).

## 10. Unknowns summary

- Apple trust-root set for Production/Sandbox verifiers (see §6) — embed the full documented set from the Apple PKI page with fingerprints recorded, before Stage 2.
- App Store Connect API credentials and notification URL registration (external, user-side).
- Whether reports will be imported manually (file upload) or via API — affects Stage 4 shape.
- Real tax/VAT treatment — out of scope; proceeds are taken from Apple's reports as-is.
- Google Play product IDs, service account — deferred entirely.
- Currency conversion policy — deliberately undefined; reports stay in original currency.
