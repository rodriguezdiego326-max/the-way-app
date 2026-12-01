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
5. Reliable notification ingestion (V2) with dedupe, ordering, retries, reconciliation.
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
- `amount_microunis bigint NULL, currency char(3) NULL` — only when store reports it; NULL otherwise
- `ingested_at timestamptz default now()`
- Unique `(store, environment, store_transaction_id, event_type, event_at)` or notification-id unique — exact key per store extension.
- Index: `(user_id)`, `(store, environment, product_id, event_at)`, `notification_id` unique.

**`private.store_entitlements`** — current paid-access state per user/product.
- `id uuid PK`, `store text`, `environment text`, `user_id uuid NOT NULL`, `product_id text`
- `status text CHECK (status IN ('active','grace','billing_retry','expired','refunded','revoked','canceled_pending_expiry'))`
- `paid_through timestamptz` — access survives until this even when status = `canceled_pending_expiry`
- `will_renew boolean`, `auto_renew_product_id text NULL`, `last_transaction_id text`
- `updated_at timestamptz`, unique `(store, environment, user_id, product_id)`
- Sandbox and production entitlements are **separate rows**; production readers only ever see `environment='production'`.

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
- **Authentication of Apple:** verify the `signedPayload` JWS with `SignedDataVerifier` (Production and Sandbox verifiers selected by the payload's environment field) plus Apple Root CA chain already pinned in `appleRoot.ts`. Reject anything that fails verification — never persist raw payload.
- **Duplicate handling:** `notification_id` unique constraint; `ON CONFLICT DO NOTHING`; response 200 regardless so Apple stops retrying a stored event.
- **Out-of-order events:** each event carries `signedDate`; the entitlement updater applies an event only if `signedDate` > the entitlement's `last_signed_date`; otherwise record it but skip state change. Transactions are always inserted (append-only ledger), entitlements are derived.
- **Retries:** Apple retries on non-2xx. Endpoint is idempotent (dedupe above) and must respond fast; heavy work (reconciliation) happens in a queued table or later cron, not in the request path.
- **Reconciliation:** nightly cron calls App Store Server API (transaction history + subscription status) for any subscription with no notification in N days and repairs entitlements; discrepancies logged to `report_import_log`-style audit.

## 4. Lifecycle mapping (Apple → entitlement)

| Event | Action |
|---|---|
| `PURCHASE` / `DID_RENEW` | upsert entitlement `active`, extend `paid_through = expiresDate` |
| `EXPIRED` | status `expired` when `now > paid_through` |
| `REFUND` (REVOKE) | status `refunded`/`revoked` with reason; access removed at once (Apple removed the right) |
| `DID_FAIL_TO_RENEW` | `billing_retry`; still `active` until `paid_through` |
| `GRACE_PERIOD` | `grace`; access continues; `paid_through` unchanged |
| `DID_CHANGE_RENEWAL_PREF/STATUS` with auto-renew off | `canceled_pending_expiry`; **access survives to `paid_through`** |
| Renewal re-enabled before expiry | back to `active` |
| App access check | production environment, status `active`/`grace`/`billing_retry` AND `now < paid_through` |

Renewal-off never cuts access early; refunds/revocations do.

## 5. Reporting endpoints (owner + aal2)

New SECURITY DEFINER functions following the `owner_portal_access()` gate (active APP_OWNER, `aal='aal2'`), all read-only, all in `private`-schema tables:
- `owner_subscription_status(p_environment)` — entitlement counts by status/product.
- `owner_transaction_page(...)` — paginated verified transactions (like `owner_list_complimentary_access`), sandbox labeled "test only."
- `owner_unresolved_purchases()` — linkage queue for `store_customers.unmatched_transaction_ids`.
- `owner_financial_summary(p_year, p_month)` — per-currency rows only; **no cross-currency totals**; distinguishes verified transactions / store-reported proceeds / reconciled payouts.
- `owner_export_csv(p_kind, p_period)` — CSV text built server-side; bookkeeping only; labeled clearly.
- Browser never touches service-role credentials; all reads go through the gated RPCs. No raw receipts or tokens are returned — decoded fields only.

## 6. External configuration required (unknowns flagged)

| Item | Status |
|---|---|
| App Store Connect: enable App Store Server Notifications V2 (Production + Sandbox URLs) | **Unknown / user action** |
| App Store Connect API key (issuer, key id, `.p8`) for Server API reconciliation | **Unknown — must be added as an edge secret; never in client** |
| In-app purchase key / original transaction verification for Production verifier | **Unknown — needs App Store Connect setup** |
| Apple payout/financial report file access (App Store Connect → Payments) | Manual download initially; automation **unknown** |
| Currency conversion method (if ever needed) | **Unknown by design** — not provided; never guessed |
| Google Play service account + RTDN topic | Deferred; schema reserved, no code |
| Whether Apple reports per-transaction proceeds in notifications (it generally does not) | Proceeds come from financial reports only; per-transaction amounts remain NULL until imported |

## 7. Complimentary access separation

`private.complimentary_access` remains the sole source of free access. Entitlement resolution for paid access checks paid tables only. No code path merges them; the dashboard shows them in separate sections with separate labels. `founding_church_slots` discounts remain pricing metadata and are not payments.

## 8. Staged rollout

1. **Stage 1 (first implementation step):** sandbox persistence only — create core tables + `store_customers`, wire the *existing* sandbox diagnostic function to additionally persist verified samples as sandbox transactions (still `grantsAccess:false`, checkout still disabled). Deliverable: real verified sandbox data flowing into the ledger with zero user-facing change.
2. **Stage 2:** App Store Server Notifications V2 (sandbox URL first), entitlement derivation, duplicate/ordering handling.
3. **Stage 3:** production verifier + production URL; enable entitlement checks behind a flag; enable real checkout in a TestFlight build only after Stage 3 verification passes.
4. **Stage 4:** financial report import + payout reconciliation + owner reporting/CSV endpoints.
5. **Stage 5:** Google Play schema extension.

## 9. Meaningful tests (per stage)

- Verifier rejects tampered JWS, wrong bundle, wrong environment, token mismatch (extend existing `scripts/test-apple-sandbox.mjs`).
- Duplicate notification → single row. Out-of-order → older event never regresses newer entitlement. Renewal-off → `paid_through` unchanged, status `canceled_pending_expiry`; refund → immediate revoke.
- Sandbox event never appears in production reporting; production entitlement read returns nothing for sandbox-only user.
- Unmatched token lands in `unmatched_transaction_ids`, never assigned.
- Financial import idempotent by row hash; cross-currency sum refuses without conversion method.
- RLS/privilege test: anon and non-owner authenticated cannot read any new table; gated RPCs deny without aal2 (pattern proven by the complimentary-access migration).

## 10. Unknowns summary

- Apple App Store Connect API credentials and notification URL registration (external, user-side).
- Whether reports will be imported manually (file upload) or via API — affects Stage 4 shape.
- Real tax/VAT treatment — out of scope; proceeds are taken from Apple's reports as-is.
- Google Play product IDs, service account — deferred entirely.
- Currency conversion policy — deliberately undefined; reports stay in original currency.

## Smallest first implementation step

Create the three core `private` tables (`store_transactions`, `store_entitlements`, `store_customers`) plus sandbox persistence in the existing owner-gated diagnostic function — while keeping checkout disabled, access unchanged, and no notification endpoint yet. This produces real verified sandbox data with the smallest blast radius.
