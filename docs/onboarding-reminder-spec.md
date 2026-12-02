# Onboarding Reminder — Implementation-Ready Specification (v5)

Status: PROPOSED. Nothing applied, deployed, scheduled, or sent. The proposed
migration lives in `docs/onboarding-reminder-migration.sql`; apply (if
approved) via `apply_migration` only. The published owner-portal functions and
the existing activity-push system (`push_preferences`, `push_devices`,
`push-activity`) are untouched by every change in this spec.

## 1. Model

Optional enrollment during onboarding, keyed to `auth.users.id`. Onboarding
stays required; no placeholder profiles; `onboarding_completed` is never
written by this feature. Enrollment happens while the user is signed in on
step 1 of the wizard, so `auth.uid()` is always available.

## 2. Server-side rollout modes (the sending safeguard)

- A single-row `private.onboarding_reminder_rollout` table holds the mode:
  `disabled` (DEFAULT after migration) | `test_only` | `production`.
- `claim_onboarding_reminder_batch` refuses to make new claims while
  `disabled` (it only recovers expired leases for bookkeeping).
- `authorize_onboarding_reminder_dispatch` refuses every dispatch while
  `disabled`, and while `test_only` restricts recipients to accounts present
  in `private.onboarding_reminder_test_accounts`.
- The absence of a cron job is explicitly NOT treated as a sending
  safeguard: even if a scheduler existed, the mode gate still blocks
  claims/dispatch while `disabled`. Enablement (cron + Vault secret) is a
  separate later migration; the mode stays `disabled` until device tests
  pass, then goes `test_only`, then `production` via the service-role-only
  `set_onboarding_reminder_rollout_mode`.

## 3. Claim lifecycle

- Initial delivery rows are created lazily by the claim batch, never by
  enrollment: stage 1 at `enrolled_at + 24h`, stage 2 at `first accepted
  stage-1 resolved_at + 7 days`. `UNIQUE (user_id, reminder_stage)` makes
  creation idempotent under concurrent runs.
- Timing is RECHECKED for every candidate row on every claim — including
  rows that already exist as `pending`, retryable `failed`, or `unknown`:
  - Stage 1 requires `now() >= current enrolled_at + 24 hours` (evaluated
    against the CURRENT `enrolled_at` at claim time, so withdrawal and
    re-enrollment re-arm the waiting period even for rows created earlier).
  - Stage 2 requires BOTH the same fresh 24-hour window since the current
    `enrolled_at` AND stage 1 to STILL be `accepted` with
    `now() >= stage-1 resolved_at + 7 days` (also evaluated at claim time).
- Attempts preserve across withdrawal/re-enrollment: the deliveries rows are
  never reset, so the two-stage cap and prior attempts survive. An account
  that exhausted stage 1 gets no new round after re-enrollment.
- Expired `status='claimed'` leases are recovered every run: the expired
  attempt is recorded `unknown` (potentially sent), counted against the
  3-attempt cap, marked retryable with a `next_retry_at` backoff.
- Attempts increment atomically inside the claim `UPDATE`, capped by a CHECK
  at 3 per stage. Each claim assigns a fresh `attempt_token` (lease token)
  and binds the claim to the device's `registration_version`.
- Backoff for retryable outcomes (failures marked retryable, and all
  `unknown` outcomes): next attempt no sooner than exactly 5 minutes after
  attempt 1, 30 minutes after attempt 2, 4 hours after attempt 3 —
  enforced by `next_retry_at` in the claim filter and verified by interval
  in the local harness.
- Permanent failures (`failure_kind = 'permanent'`, no `next_retry_at`) are
  never retried automatically.
- Rollout permission is FAIL-CLOSED and expressed identically in every
  eligibility predicate (claim candidates, claim UPDATE, dispatch
  authorization): permission is exactly
  `mode = 'production'` OR (`mode = 'test_only'` AND the account is on the
  test allowlist). A missing or disabled mode satisfies neither branch and
  grants nothing; the authorization additionally refuses a NULL or
  `disabled` mode outright with `dispatch_refused_rollout_disabled`.
- Concurrency (stated precisely): the claim's UPDATE re-checks only the
  DELIVERY row's own fresh version at lock time — its `status`, retry
  window, and `attempts` — so a delivery changed by another worker (a
  newly imposed backoff, a recorded result, a permanent failure) is
  skipped rather than claimed through a stale snapshot. The re-joined
  `state`/`devices` predicates and the rollout mode, however, evaluate on
  the statement's snapshot: rejoining those tables inside the same UPDATE
  does NOT guarantee fresh visibility of concurrent changes to them. The
  local sequential tests likewise establish eligibility BEFORE the call —
  they do not exercise changes occurring between candidate selection and
  the UPDATE. Therefore the separate pre-dispatch authorization remains
  MANDATORY: a concurrent change (consent loss, completion, mode switch,
  allowlist removal, device disablement, token rotation) may make a claim
  obsolete, and authorization must refuse it before sending — subject to
  the separately documented authorization-to-APNs race. No broad locking
  redesign is added for this; the layers are deliberately distinct:
  (a) delivery-row update guards, (b) snapshot-based eligibility checks at
  claim time, (c) the later per-dispatch check immediately before send.
- `record_onboarding_reminder_result` updates only where the stored
  `attempt_token` matches AND status is still `claimed` — a stale worker can
  never overwrite a newer attempt's result, and rows already `accepted` are
  final (no retries after acceptance). `resolved_at` is recorded for
  accepted, failed, AND unknown outcomes.
- Explicitly acknowledged: an ambiguous outcome (network error, timeout with
  no APNs response) is recorded `unknown`, not "not sent." APNs may have
  accepted it. The collapse ID is set to the account/stage key but is NOT
  relied upon — it cannot suppress a notification APNs already delivered.
- Guarantee (corrected): at most one RECORDED accepted result per stage.
  Actual duplicate delivery remains possible after an ambiguous outcome and
  is accepted; no exactly-once delivery is promised.

## 4. Enrollment lifecycle

- Enrollment FIRST checks whether onboarding is already complete (a profile
  with `onboarding_completed = true` exists): if so it returns `completed`
  and writes NOTHING — a completed account can never be newly enrolled,
  without waiting for the next claim batch to notice.
- Repeated enrollment while consent is active keeps the original
  `enrolled_at` (no clock reset).
- Re-enrollment after explicit withdrawal restarts the 24-hour clock (and
  the claim-time timing recheck honors the new `enrolled_at`) but preserves
  deliveries and attempt history — the two-stage cap and prior attempts
  survive, so an account that exhausted stage 1 gets no new round.
- `status='completed'` is terminal: enrollment on an already-completed
  account returns `completed` WITHOUT updating the existing state row (the
  state row itself is transitioned to `completed` lazily by the claim
  batch, which observes completion and then stops selecting the account
  for claims or dispatch); no further claims or dispatch authorizations
  select the account.
- Deletion cascades remove state, devices, deliveries, and test-allowlist
  rows (all FK `auth.users ON DELETE CASCADE`).

## 5. Account and device security

- Clarification: "authenticated owner functions" are self-service — each
  signed-in user manages only their OWN reminder settings (enroll, withdraw,
  status, deregister device). This is not an APP_OWNER-only restriction;
  `private.is_app_owner()` and the owner-portal MFA gate are deliberately not
  involved. Cross-account access is impossible because the owner is always
  resolved from `auth.uid()`; no user-ID parameter exists on any
  client-reachable function.
- Withdrawal is account-wide: consent off + every device row disabled.
- `get_onboarding_reminder_status()` returns only
  `(consent_active, status, enrolled_at)` — no tokens — so the consent toggle
  works after relaunch.
- Registration ownership under concurrency: the cross-account invalidation
  and the device upsert run inside a per-installation advisory transaction
  lock, so two accounts registering the same installation serialize. The
  `UNIQUE (user_id, installation_id, environment)` key backstops the upsert
  itself (UPDATE-then-INSERT alone is NOT relied upon). Every registration
  event bumps `registration_version`.
- Sign-out / account switch: the app calls
  `deregister_onboarding_reminder_device(installation_id)` while still
  authenticated, mirroring `releasePushForSignOut`.
  - Documented limitation — the NEXT account does NOT enroll: deregistration
    disables the previous account's row, so no reminder from account A can
    dispatch to a device now used by account B through A's row. But if
    sign-out deregistration FAILS (offline, revoked session), the old row
    stays enabled until one of: (a) the next enrollment on the same
    installation (which invalidates cross-account rows under the advisory
    lock), or (b) APNs reporting the token unregistered (recorded as
    `failed` + device invalidation). Absolute cross-account protection is
    NOT claimed; defense-in-depth layers are: sign-out deregistration,
    enrollment-time cross-account invalidation, per-dispatch authorization
    re-checks, and APNs feedback.
- Token rotation: handled by the upsert, which bumps
  `registration_version`. A result or dispatch decision bound to an old
  version can neither dispatch to nor invalidate the newly rotated token
  (both the authorization check and the invalidation update compare
  versions). Permission revocation is handled by the app calling deregister
  (or withdraw) when it detects the system permission is no longer granted.

## 6. Backend transport

- Edge function `push-onboarding-reminder` (Deno): shared-secret header
  (`x-push-secret`, value stored as an edge secret at enablement), CORS on
  every response, `verify_jwt: false` (cron/secret-caller model, same as
  push-activity).
- Flow per claimed delivery:
  1. `authorize_onboarding_reminder_dispatch(delivery_id, attempt_token)` —
     IMMEDIATELY before the APNs request, re-validates: rollout mode,
     lease token + expiry, test allowlist (in `test_only`), consent +
     state, onboarding completion, timing against the current clock and
     current `enrolled_at`, device availability, `registration_version`
     (token-rotation binding), and quiet hours. On success it returns the
     CURRENT token, environment, timezone, language, and version to
     dispatch. Any refusal raises `dispatch_refused_<reason>`
     (`rollout_disabled`, `stale_claim`, `consent_lost`,
     `not_allowlisted`, `onboarding_completed`, `not_due_yet`,
     `device_unavailable`, `token_rotated`, `quiet_hours`).
  2. Send via `_shared/apns.ts` (credentials stay server-side).
  3. `record_onboarding_reminder_result` per outcome: `accepted` on APNs
     200; `failed` retryable=true on retryable provider errors (5xx,
     timeouts marked retryable by classification) with backoff;
     `failed` retryable=false (+ invalidate device, version-guarded) on
     410/Unregistered and other permanent errors — never auto-retried;
     `unknown` on network errors/timeout with no APNs response.
  4. A `dispatch_refused_token_rotated` refusal is recorded as
     `unknown` WITHOUT device invalidation (the rotated token must
     survive); other refusals are recorded per reason
     (`stale_claim`/`consent_lost`/`onboarding_completed`/`not_due_yet`/
     `quiet_hours`/`device_unavailable` → `unknown` with no invalidation;
     `rollout_disabled`/`not_allowlisted` → `unknown`; the edge function
     aborts the batch on `rollout_disabled`).
- These RPCs are public-schema, service-role-only wrappers — the private
  schema itself is never exposed through the client API, and direct table
  privileges are revoked from every role including `service_role`.
- Documented unavoidable race AFTER the final authorization: a withdrawal,
  consent loss, or onboarding completion between the authorization call and
  the APNs request can still let one notification arrive. This race is
  inherent and accepted; the authorization window is simply made as short as
  possible by calling it immediately before each request.

## 7. Copy (final)

- EN: "Finish setting up SOLAPATH" / "Continue your setup whenever you're
  ready."
- ES: "Termina de configurar SOLAPATH" / "Continúa la configuración cuando
  quieras."
- Payload: `solapath_type: 'onboarding_reminder'` — deliberately ignored by
  the existing tap handler, so no navigation code changes.

## 8. Tap and foreground behavior (code-reviewed expectations only)

Until physically tested on a device, these are expectations from reading the
code, not verified device behavior: cold-start signed-in incomplete lands in
onboarding via existing routing; cold-start signed-out goes sign-in →
onboarding; already-completed accounts land in the main app (which is exactly
why no new "go to onboarding" tap action is added); backgrounded resume and
foreground receipt surface the onboarding wizard already on screen.

## 9. Testing and rollout

- Default mode after migration: `disabled`. No cron job, no Vault secret in
  this migration — and the mode, not cron absence, is the sending safeguard.
- Controlled testing: accounts are added to
  `private.onboarding_reminder_test_accounts` via the service-role-only
  `set_onboarding_reminder_test_account`; mode is switched to `test_only`
  (claims and dispatch restricted to allowlisted accounts);
  `prepare_onboarding_reminder_test` may then backdate `enrolled_at` for
  those accounts only — production timing rules are never shortened
  globally. One-shot dispatch runs the real edge function path manually with
  the secret header, so tests exercise production logic. Cron stays absent
  during testing.
- Local logic validation (no real users, no notifications): the concurrency
  and lifecycle cases in section 11 were exercised against an isolated
  local Postgres (PGlite, in-memory, synthetic UUID rows standing in for
  `auth.users`); see section 11 for what passed and what remains untested.
- Device tests: enroll (rows created, no profile), deny prompt (no rows),
  withdraw/re-enroll (clock restart, history preserved), completion (no
  further sends), all five tap states in section 8, timezone unknown
  (deferred), quiet-hours boundaries, 24h/7d timing, retry backoff and
  permanent-failure no-retry, token rotation mid-claim, account switch, and
  activity-push regression (existing preferences unaffected).

## 10. File-by-file implementation plan

1. `docs/onboarding-reminder-migration.sql` — the proposed migration (apply
   only on approval, via `apply_migration`).
2. `supabase/functions/push-onboarding-reminder/index.ts` — new edge function
   (claim → per-delivery authorize → APNs → record; secret header; CORS;
   refusal-reason mapping; `unknown` on ambiguity).
3. `supabase/config.toml` — add `[functions.push-onboarding-reminder]` with
   `verify_jwt = false`. No cron entry.
4. `src/lib/onboardingReminders.ts` — new client module: timezone capture
   (`Intl.DateTimeFormat().resolvedOptions().timeZone`), installation-id
   reuse, permission request gating (system prompt only after the user taps
   the reminder action), enroll/withdraw/status/deregister RPC wrappers.
5. `src/components/Onboarding.tsx` — consent card on step 1 (after the name
   step content) with toggle for withdrawal; copy from section 7.
6. `src/App.tsx` — call deregistration during sign-out (alongside
   `releasePushForSignOut`), best-effort with failure tolerated per
   section 5; no routing changes.
7. Enablement (deferred, separate migration): Vault secret, secret-reader
   function, `cron.schedule` hourly job, then `set_onboarding_reminder_rollout_mode('test_only')`
   — only after a compatible TestFlight build exists and the device-test
   plan passes; `production` mode is a later, deliberate step.

## 11. Local validation results (isolated, synthetic — no real users, no sends)

Exercised against an in-memory PGlite Postgres (`@electric-sql/pglite`,
already a dev dependency) with a stub `auth` schema; synthetic UUIDs stand
in for accounts; nothing touched production data. Command:
`node scripts/test-onboarding-reminder-local.mjs` — exit 0, 85/85 checks
PASS across 17 sections. IMPORTANT CAVEAT: PGlite runs each statement to
completion on a single connection, so every "concurrency" scenario below
was exercised SEQUENTIALLY (the state another worker would observe,
including the lock-time re-checks in the claim UPDATE) — not as truly
simultaneous sessions; no isolated multi-session PostgreSQL environment was
available, so true concurrent-session behavior remains UNPROVEN. Verified
PASS:

- Disabled mode (the migration default) blocks claims (zero rows) and
  refuses dispatch with `dispatch_refused_rollout_disabled`; expired-lease
  recovery STILL runs while disabled (recorded `unknown`, retryable, exact
  5-minute backoff at attempt 1) even though no new claims are made.
- Enrollment: state row created with active consent, no profile row written;
  enrollment on an account with `onboarding_completed = true` returns
  `completed` and writes nothing (eager check) and does NOT update the
  existing state row (the enrolled→completed transition happens lazily in
  the claim batch).
- Re-enrollment re-arms the 24-hour window for EXISTING stage-1 rows in
  each of the three states — `pending`, retryable `failed`, and `unknown` —
  each with retry times already due: zero claims before the new 24-hour
  window, then exactly one claim after it.
- Stage 2 honors BOTH gates: no claim before the fresh 24-hour window after
  re-enrollment even when stage 1 has been accepted for 8 days, then a
  claim once both the 24-hour and 7-day gates pass; dispatch authorization
  likewise refuses stage 2 with `not_due_yet` before the fresh 24-hour
  window.
- Device-less accounts are filtered BEFORE the batch limit (invalidated
  devices, batch limit 2, the specific eligible device-ful account appears
  in the result; an empty result would fail the check).
- Expired-lease recovery records `unknown` with retryable `next_retry_at`
  at EXACTLY 5 minutes (attempt 1), 30 minutes (attempt 2), and 4 hours
  (attempt 3) — interval-verified; an `unknown` row is not re-claimed
  before `next_retry_at` but IS re-claimed once due; attempts cap at 3 and
  the row is not re-claimed after the cap.
- Permanent failure (`retryable = false`) is recorded without
  `next_retry_at` and is never re-claimed.
- A wrong (stale) `attempt_token` cannot overwrite the claimed row; a NULL
  status is rejected explicitly (`invalid_status`); `accepted` is recorded
  with `resolved_at` and is final (a later record call cannot overwrite it).
- Dispatch authorization succeeds for a valid claim, refuses with
  `dispatch_refused_token_rotated` after a same-installation
  re-registration (version bump), and a failed-result recording bound to the
  OLD claim does NOT invalidate the rotated token (version stays 2, row
  still enabled).
- Account switch: with account A's device enabled and valid, registering
  the same installation/environment for account B disables A's row and
  enables B's row (sequential validation of the advisory-lock path).
- Quiet hours: the timezone is chosen from `pg_timezone_names` by its ACTUAL
  current local hour (a zone at hour 18 for the allow window, hour 3 for
  quiet) — no synthesized zone names; authorization refuses with the exact
  `dispatch_refused_quiet_hours` and succeeds again after the timezone is
  restored.
- Direct table privileges: zero grants to PUBLIC/anon/authenticated/
  service_role on all five private tables (information_schema check in the
  local database).
- Withdrawal preserves delivery history and disables all account devices;
  after re-enroll + onboarding completion, the claim batch transitions the
  state to `completed`.
- test_only exclusion: a FULLY eligible account that is NOT allowlisted is
  not claimed in `test_only`; the same account is claimed once allowlisted
  (positive control).
- Terminal stage 1 never creates stage 2: a permanently failed stage-1 row
  (attempts=3, 8 days old) is neither re-claimed nor scheduled for stage 2;
  likewise an exhausted `unknown` stage-1 row.
- Rollout matrix (fail-closed, new section 16): `disabled` + allowlisted
  grants NOTHING (zero claims; dispatch refused `rollout_disabled` for a
  previously valid claim); `disabled` + non-allowlisted: no claim;
  `test_only` + allowlisted: claim succeeds; `test_only` + allowlist
  removed: no NEW claim; a previously valid claim is refused by dispatch
  authorization after each of: withdrawal (`consent_lost`), onboarding
  completion (`onboarding_completed`), rollout disablement
  (`rollout_disabled`), and allowlist removal (`not_allowlisted`).

NOT covered locally (requires the live database, real roles, or devices):
RLS behavior under real Supabase roles, the privilege grants as applied on
managed Postgres, advisory-lock semantics and lock-time eligibility
re-checks under TRUE simultaneous sessions (the delivery-row update guards
are designed for that case and their sequential equivalents pass, but no
multi-session PostgreSQL environment was available to prove it; changes to
state/devices/mode between candidate selection and the claim UPDATE are
NOT exercised and are delegated to the mandatory pre-dispatch
authorization), and all device/APNs behavior.
