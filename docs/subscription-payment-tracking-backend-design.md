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

```sql
/*
# Stage 1: Sandbox Purchase Persistence (owner-only diagnostics)

1. New Tables
- `private.apple_sandbox_transactions`
  - Append-only ledger of Apple SANDBOX transactions that the app owner
    submitted and that passed full server-side signature verification.
  - `id` uuid PK
  - `transaction_id` text NOT NULL — Apple transactionId.
  - `signed_date` timestamptz NOT NULL — Apple signedDate of THIS verified payload.
  - UNIQUE (transaction_id, signed_date) — deduplicates byte-identical
    resubmissions while RETAINING re-signed versions of the same transaction
    (e.g. active_sample → revoked). Nothing verified is ever discarded.
  - `signed_payload_hash` text NOT NULL — SHA-256 of the verified JWS payload,
    making each row's exact verified content auditable.
  - `original_transaction_id` text NOT NULL — subscription lineage key.
  - `user_id` uuid NOT NULL REFERENCES auth.users(id) — the authenticated caller
    whose verified appAccountToken matched; linkage is verified, never guessed.
  - `app_account_token` uuid NOT NULL — decoded token; equals user_id (enforced
    by policy.ts account_mismatch check before persistence).
  - `product_id` text NOT NULL — one of the four known SOLAPATH product ids.
  - `state` text NOT NULL CHECK ('active_sample','expired','revoked','superseded').
  - `expires_at` timestamptz NOT NULL, `verified_at` timestamptz NOT NULL DEFAULT now().
2. Security
- RLS enabled. ALL privileges revoked from PUBLIC, anon, authenticated, service_role.
- INSERT is granted to `service_role` ONLY. The edge function writes through its
  service-role client AFTER Apple verification succeeds. There is NO INSERT grant
  and NO INSERT policy for anon or authenticated: an authenticated app owner
  CANNOT write a fabricated "verified" row through the Data API. Owner status
  alone never authorizes ledger writes — only the trusted server does, and only
  after Apple's signature checks pass.
- SELECT granted to `authenticated` with policy auth.uid() = user_id (own rows
  only). The private schema is not exposed through the Data API, so this grant
  is defense in depth; future dashboard reads go through an owner+aal2 RPC.
- No UPDATE or DELETE grant for any role: the ledger is append-only.
3. Notes
- Sandbox-only by name and by contract; nothing here grants app access
  (grantsAccess stays false) and nothing here is revenue.
- No top-level transaction control (tool wraps in a transaction).
*/

CREATE TABLE IF NOT EXISTS private.apple_sandbox_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id text NOT NULL,
  signed_date timestamptz NOT NULL,
  signed_payload_hash text NOT NULL,
  original_transaction_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  app_account_token uuid NOT NULL,
  product_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('active_sample','expired','revoked','superseded')),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT apple_sandbox_tx_identity UNIQUE (transaction_id, signed_date)
);

CREATE INDEX IF NOT EXISTS apple_sandbox_tx_user_idx
  ON private.apple_sandbox_transactions(user_id, verified_at DESC);

CREATE INDEX IF NOT EXISTS apple_sandbox_tx_lineage_idx
  ON private.apple_sandbox_transactions(original_transaction_id, signed_date);

ALTER TABLE private.apple_sandbox_transactions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.apple_sandbox_transactions
  FROM PUBLIC, anon, authenticated, service_role;

DROP POLICY IF EXISTS "select own sandbox transactions" ON private.apple_sandbox_transactions;
CREATE POLICY "select own sandbox transactions"
  ON private.apple_sandbox_transactions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

GRANT SELECT ON private.apple_sandbox_transactions TO authenticated;
GRANT INSERT, SELECT ON private.apple_sandbox_transactions TO service_role;
```

### 9.2 Exact files/functions that would change

| File | Change |
|---|---|
| `supabase/functions/apple-subscription-sandbox/index.ts` | After a successful `describeVerifiedSample(...)`, compute the SHA-256 of the verified payload and insert one row through the function's **service-role client** (`SUPABASE_SERVICE_ROLE_KEY` — the trusted-server path; the caller's authenticated client is used only for the existing auth/role gate). The insert targets the existing `client` variable pattern already present for other functions in this repo: a second `createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)` instance, used solely for this insert. Add `persisted: boolean` (and `persistenceError?: string` on failure) to the JSON response. Everything else — auth, APP_OWNER role gate, 32 KB body cap, verification, `grantsAccess: false` — unchanged. The client-side `native.finish()` flow in `src/lib/appleSubscriptions.ts` is untouched. |
| `supabase/functions/apple-subscription-sandbox/policy.ts` | **No change.** The existing account-token, bundle, environment, product, and date validation stays exactly as-is and remains the gate before persistence. |
| `src/lib/appleSubscriptions.ts` | **No change required.** The client contract is unchanged (`verified`, `environment`, `grantsAccess`, `transactionId`, …); `persisted` is additive and ignored by the current UI. |
| `supabase/migrations/<timestamp>_apple_sandbox_persistence.sql` | New tracked migration containing §9.1 verbatim. |
| Deployed function | Redeploy `apple-subscription-sandbox` via the edge-function deploy tool (out of scope here). |

### 9.3 Who performs inserts, and why an owner cannot fabricate ledger rows

**The database role that inserts is `service_role`, used only by the edge function.** Writes are restricted to the trusted server: the edge function first authenticates the caller (Bearer JWT), confirms the APP_OWNER role, verifies the Apple signature in full, re-checks token/bundle/environment/product in `policy.ts`, and only then inserts via its service-role client.

**Direct-API fabrication is impossible by construction:** the migration grants INSERT to `service_role` only and creates no INSERT policy. `authenticated` has SELECT on own rows and nothing else; the `private` schema is additionally not reachable through the Data API. An owner who holds a valid session and APP_OWNER status — or anyone holding the anon key — has no path to write a row, fabricated or otherwise. The prior draft's `authenticated` INSERT policy is explicitly rejected because it would have let the owner persist unverified payloads that indistinguishably look Apple-verified.

Linkage itself remains the pre-existing verified check: `policy.ts` rejects the sample with `account_mismatch` unless the decoded `appAccountToken` equals the calling user's id, so `user_id` is always the authenticated caller and `app_account_token` always equals it. No guessing path exists. (The broader `store_customers` unresolved-purchase queue from §2.1 is a later stage; Stage 1 has no unmatched rows because the token must match to persist at all.)

### 9.4 Repeated transaction IDs and changed signed data

The dedupe key is `(transaction_id, signed_date)`, not `transaction_id` alone, with a `signed_payload_hash` recorded per row:

- **Byte-identical resubmission** (same transaction, same signed payload — restore-purchase re-run, app restart, client retry): `ON CONFLICT (transaction_id, signed_date) DO NOTHING`; the ledger keeps exactly one row; both responses succeed. This is the only thing the conflict clause discards.
- **Same transaction ID with changed signed data** (Apple re-signs, e.g. `active_sample` → `revoked`, which carries a new `signedDate`): the new payload has a different `signed_date`, so the conflict clause does **not** trigger — the re-signed version is inserted as a new row under the same `transaction_id` and `original_transaction_id` lineage. Nothing is lost; the latest row by `signed_date` is the current state, and the earlier row remains as history. A blanket `ON CONFLICT (transaction_id) DO NOTHING` was explicitly rejected because it would silently discard the newer verified state (e.g. a revocation) forever.
- **Anomaly guard:** identical `transaction_id` + `signed_date` but different payload bytes cannot occur for genuinely Apple-signed data (the signature covers the payload). If the function observes a conflict where the stored `signed_payload_hash` differs from the incoming one, it logs the anomaly server-side and reports `persisted: false` with `persistenceError: "duplicate_state_mismatch"` rather than overwriting or trusting either version.

Distinct transactions (renewals, repurchases) always get their own rows keyed by their own `transaction_id` under the same `original_transaction_id` lineage — the ordering key later stages use.

### 9.5 How production payloads are rejected

Three independent layers, all pre-existing:
1. The verifier is constructed with `Environment.SANDBOX` — a Production-signed JWS fails certificate/environment verification in `verifyAndDecodeTransaction` and the function returns `verification_failed`.
2. `policy.ts` re-checks `tx.environment !== 'Sandbox'` → `sandbox_required`.
3. The table is sandbox-only by name and by contract; nothing else can write to it (no other grants).

### 9.6 Exact response when verification succeeds but persistence fails

Verification and persistence are reported independently, and persistence failure never implies the transaction was saved. HTTP status stays 200 (the diagnostic succeeded; a 4xx/5xx would misrepresent it) and `grantsAccess` is `false` in every case:

```json
{
  "verified": true,
  "environment": "Sandbox",
  "grantsAccess": false,
  "transactionId": "2000000123456789",
  "productId": "com.rfgforge.solapath.plus.monthly",
  "expiresAt": "2026-12-02T12:00:00.000Z",
  "state": "active_sample",
  "persisted": false,
  "persistenceError": "insert_failed"
}
```

- `persisted: false` is authoritative: nothing was saved. `persistenceError` carries a coarse machine code only — `insert_failed` (generic), `duplicate_state_mismatch` (the §9.4 anomaly), `db_unavailable` — never row contents, SQL text, tokens, or user data. The Postgres error details go to the server log only.
- On success the same body appears with `persisted: true` and no `persistenceError`.
- The current client ignores both fields, so the contract is additive and backward compatible.
- A systematic failure (e.g. migration not yet applied) is visible as every response carrying `persisted: false` + `persistenceError: "db_unavailable"` plus the server log, rather than as broken verification.

### 9.7 Tests (extend `scripts/test-apple-sandbox.mjs` or add a sibling node test)

1. **Invalid signature:** tamper the signed transaction JWS → endpoint returns `verification_failed`, nothing persisted.
2. **Wrong bundle:** decoded payload with a foreign bundle id → rejected (`sandbox_required`/verification failure), nothing persisted.
3. **Wrong product:** valid signature, product id outside the four allowed → `invalid_product`, nothing persisted.
4. **Wrong account token:** `appAccountToken` ≠ caller id → `account_mismatch`, nothing persisted.
5. **Duplicate transactions:** submit the same signed transaction twice (same signed JWS bytes, verified by a mocked verifier in the test harness) → the second insert hits the `(transaction_id, signed_date)` unique constraint with `ON CONFLICT DO NOTHING`; ledger count stays 1; both responses succeed with `persisted: true`.
6. **Same transaction, changed signed data:** a re-signed payload (new `signedDate`, state `revoked`) → inserted as a second row; ledger count becomes 2; the earlier `active_sample` row is retained.
7. **Sandbox isolation:** a Production-environment payload → rejected; the table contains zero production rows; `grantsAccess` is `false` in every response.
8. **No direct-API fabrication:** with a valid authenticated owner session (or the anon key), attempt `INSERT` into `private.apple_sandbox_transactions` through the Data API → permission denied; the owner session can only SELECT own rows. Confirms INSERT is service-role-only.
9. **RLS (catalog checks + policy probe):** anon cannot SELECT; authenticated user B cannot see user A's rows; UPDATE/DELETE denied to every non-service role.

### 9.8 Explicitly out of scope for Stage 1

App Store Server Notifications V2, production verification or entitlements, financial report imports, payouts, Google Play, checkout enablement, and any change to complimentary access (`grantsAccess: false` preserved; `private.complimentary_access` untouched).

## 10. Unknowns summary

- Apple trust-root set for Production/Sandbox verifiers (see §6) — embed the full documented set from the Apple PKI page with fingerprints recorded, before Stage 2.
- App Store Connect API credentials and notification URL registration (external, user-side).
- Whether reports will be imported manually (file upload) or via API — affects Stage 4 shape.
- Real tax/VAT treatment — out of scope; proceeds are taken from Apple's reports as-is.
- Google Play product IDs, service account — deferred entirely.
- Currency conversion policy — deliberately undefined; reports stay in original currency.
