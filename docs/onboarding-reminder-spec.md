# Onboarding Reminder — Implementation-Ready Specification (v4)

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

## 2. Claim lifecycle

- Initial delivery rows are created lazily by the claim batch, never by
  enrollment: stage 1 at `enrolled_at + 24h`, stage 2 at `first accepted stage-1
  resolved_at + 7 days`. `UNIQUE (user_id, reminder_stage)` makes creation
  idempotent under concurrent runs.
- Expired `status='claimed'` leases are recovered every run: the expired
  attempt is recorded `unknown` (potentially sent), which counts against the
  3-attempt cap. A lease is then re-claimable only while `attempts < 3`.
- Attempts increment atomically inside the claim `UPDATE`, capped by a CHECK
  at 3 per stage. Each claim assigns a fresh `attempt_token` (lease token).
- `record_onboarding_reminder_result` updates only where the stored
  `attempt_token` matches AND status is still `claimed` — a stale worker can
  never overwrite a newer attempt's result, and rows already `accepted` are
  final (no retries after acceptance).
- Explicitly acknowledged: an ambiguous outcome (`network_error`, timeout with
  no APNs response) is recorded `unknown`, not "not sent." APNs may have
  accepted it. The collapse ID is set to the account/stage key but is NOT
  relied upon — it cannot suppress a notification APNs already delivered.
  Guarantee: at most one *accepted* send per stage; a rare duplicate after an
  ambiguous timeout is possible and accepted.

## 3. Enrollment lifecycle

- Repeated enrollment while consent is active keeps the original
  `enrolled_at` (no clock reset).
- Re-enrollment after explicit withdrawal restarts the 24-hour clock but
  preserves deliveries and attempt history — the two-stage cap and prior
  attempts survive, so an account that exhausted stage 1 gets no new round.
- `status='completed'` is terminal: set lazily by the claim batch when it
  observes a profile with `onboarding_completed = true`; enroll then returns
  `completed` and writes nothing; no further claims ever select the account.
- Deletion cascades remove state, devices, and deliveries
  (all three FK `auth.users ON DELETE CASCADE`).

## 4. Account and device security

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
- Sign-out / account switch: the app calls
  `deregister_onboarding_reminder_device(installation_id)` while still
  authenticated, mirroring `releasePushForSignOut`. Enrollment additionally
  invalidates the same installation registered under any *other* account, so
  an old account's reminder can never reach a device now used by a different
  account. Token rotation is handled by the upsert (new token re-enables the
  row); permission revocation is handled by the app calling deregister (or
  withdraw) when it detects the system permission is no longer granted.

## 5. Backend transport

- Edge function `push-onboarding-reminder` (Deno): shared-secret header
  (`x-push-secret`, value stored as an edge secret at enablement), CORS on
  every response, `verify_jwt: false` (cron/secret-caller model, same as
  push-activity).
- Calls `claim_onboarding_reminder_batch(lease_seconds, max)` with the
  service-role client, sends via `_shared/apns.ts` (credentials stay
  server-side), then calls `record_onboarding_reminder_result` per device:
  `accepted` on 200, `failed` (+ invalidate device) on 410/Unregistered,
  `failed` on non-retryable errors, `unknown` on network errors/timeout.
  These two RPCs are public-schema, service-role-only wrappers — the private
  schema itself is never exposed through the client API.
- Pre-dispatch rechecks happen inside the claim: consent active, not
  completed, device enabled + not invalidated, quiet-hours window satisfied.
  Documented unavoidable race: a withdrawal or onboarding completion after
  dispatch can still let one already-claimed notification arrive.

## 6. Copy (final)

- EN: "Finish setting up SOLAPATH" / "Continue your setup whenever you're
  ready."
- ES: "Termina de configurar SOLAPATH" / "Continúa la configuración cuando
  quieras."
- Payload: `solapath_type: 'onboarding_reminder'` — deliberately ignored by
  the existing tap handler, so no navigation code changes.

## 7. Tap and foreground behavior (code-reviewed expectations only)

Until physically tested on a device, these are expectations from reading the
code, not verified device behavior: cold-start signed-in incomplete lands in
onboarding via existing routing; cold-start signed-out goes sign-in →
onboarding; already-completed accounts land in the main app (which is exactly
why no new "go to onboarding" tap action is added); backgrounded resume and
foreground receipt surface the onboarding wizard already on screen.

## 8. Testing and rollout

- Scheduling and automatic sending are disabled by default: this migration
  creates no cron job and no Vault secret. A later enablement migration adds
  the Vault secret, the secret-reader function, and the hourly cron only
  after device tests pass.
- Controlled testing: accounts are added to
  `private.onboarding_reminder_test_accounts` via the service-role-only
  `set_onboarding_reminder_test_account`; `prepare_onboarding_reminder_test`
  may then backdate `enrolled_at` for those accounts only — production timing
  rules are never shortened globally. One-shot dispatch runs the real edge
  function path manually with the secret header, so tests exercise production
  logic. Cron stays absent during testing.
- Device tests: enroll (rows created, no profile), deny prompt (no rows),
  withdraw/re-enroll (clock restart, history preserved), completion (no
  further sends), all five tap states in section 7, timezone unknown
  (deferred), quiet-hours boundaries, 24h/7d timing, and activity-push
  regression (existing preferences unaffected).

## 9. File-by-file implementation plan

1. `docs/onboarding-reminder-migration.sql` — the proposed migration (apply
   only on approval, via `apply_migration`).
2. `supabase/functions/push-onboarding-reminder/index.ts` — new edge function
   (claim → APNs → record; secret header; CORS; `unknown` on ambiguity).
3. `supabase/config.toml` — add `[functions.push-onboarding-reminder]` with
   `verify_jwt = false`. No cron entry.
4. `src/lib/onboardingReminders.ts` — new client module: timezone capture
   (`Intl.DateTimeFormat().resolvedOptions().timeZone`), installation-id
   reuse, permission request gating (system prompt only after the user taps
   the reminder action), enroll/withdraw/status/deregister RPC wrappers.
5. `src/components/Onboarding.tsx` — consent card on step 1 (after the name
   step content) with toggle for withdrawal; copy from section 6.
6. `src/App.tsx` — call deregistration during sign-out (alongside
   `releasePushForSignOut`); no routing changes.
7. Enablement (deferred, separate migration): Vault secret, secret-reader
   function, `cron.schedule` hourly job — only after a compatible TestFlight
   build exists and the device-test plan passes.

## 10. Blockers

- Implementation approval; new TestFlight build for device verification;
  physical TestFlight gates 1–60 remain never-run by standing rule. The
  Apple purchase-sandbox issue (FB25797217) is unrelated to notification
  development and does not block it.
