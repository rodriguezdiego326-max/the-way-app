# Consent-card prerequisite: refresh without re-enrollment

## Finding

The current `enroll_onboarding_reminder` definition explicitly sets consent to
true and restarts the waiting period after withdrawal. That is correct for an
explicit opt-in. It is unsafe for automatic app resume or token rotation:
a status read can show active consent, another device can withdraw, and a
subsequent enrollment call would restore that consent.

Do not wire automatic refresh to the enrollment RPC. The app-side card is
not yet implemented. The endpoint was applied with explicit user approval on
2026-12-02; this PR has no UI changes.

## Applied server contract

`docs/onboarding-reminder-device-refresh-migration.sql` adds only
`public.refresh_onboarding_reminder_device(uuid,text,text,integer,text,text)`.
Arguments match enrollment: installation UUID, token, environment, build,
timezone, language. Authenticated callers act only as `auth.uid()`; there is
no supplied account ID. Anonymous, PUBLIC, and service-role execution are
revoked; no table access is granted.

Results:

| Result | Meaning | App behavior |
|---|---|---|
| `refreshed` | Existing active device updated under active consent | Keep reminder enabled |
| `not_enrolled` | Consent absent, withdrawn, or not enrolled | Show off; never auto-enroll |
| `completed` | Profile or reminder state is completed | Stop reminder lifecycle |
| `device_inactive` | Device absent, disabled, invalidated, or wrong environment | Require an explicit opt-in action to register again |

The function locks the caller's state row before taking the same installation
advisory lock used by enrollment/deregistration. Withdrawal already updates
that state row first. It updates only an existing enabled, non-invalidated
own device; it never inserts, enables, restores consent, changes enrollment
timing, resets attempts, alters rollout, or takes another account's device.
Language and token metadata are refreshed; registration version increments.
Unknown timezone is stored as NULL, deferring sends under the existing gate.

The reviewed sender's final authorization remains mandatory. This addition
cannot eliminate the existing completion/withdrawal-to-APNs race or guarantee
cleanup after offline sign-out. No such guarantee is claimed.

## Next app implementation

The database prerequisite is applied. Next:

1. Add a bilingual optional consent card on the name step. Never request
   system permission without an explicit tap; denied permission causes no
   enrollment writes. Do not change onboarding completion or create profiles.
2. Use enrollment only for explicit opt-in/re-opt-in. Show state from the
   authenticated status RPC, not a locally persisted consent flag.
3. Use the new refresh RPC for existing-consent resume/token rotation. A
   failed/refused refresh must never fall back to enrollment.
4. Bind asynchronous work to the initiating account/session; cancel and
   discard stale permission/token/RPC results on sign-out or account change.
   Serialize conflicting actions. Do not let a late callback use a new
   account's session.
5. Account-wide withdrawal uses the existing withdraw RPC. Before sign-out,
   cancel pending reminder work and best-effort deregister while authenticated.
   Do not change activity-push preferences or tap routing.
6. Confirm only the supported native iOS path uses APNs. Web/Android must
   not attempt APNs enrollment. TestFlight uses the production APNs environment,
   independently of StoreKit sandbox purchase testing.
7. Test permission denial, withdrawal, stale callbacks, account switching,
   completion, language, token rotation, and activity-push regression before
   making a device build. Sending remains disabled throughout implementation.

## Actual validation

`node scripts/test-onboarding-reminder-device-refresh.mjs`: **38 PASS / 0 FAIL**.

The standalone test replays the repository's foundation, seed, and corrective
migration into an isolated PGlite database with synthetic accounts, then
applies this proposed SQL there. It checks active token refresh, unchanged
consent/timing, withdrawal, deregistration, account switching, completion,
argument validation, ACLs, local role denials, no new direct table grants,
unchanged existing function definitions/ACLs, and unchanged disabled rollout.

Not tested: real authenticated REST sessions, simultaneous
PostgreSQL connections, real permission/token callbacks, APNs, or TestFlight.
The lock-order reasoning is not a claim of a concurrent-session test pass.
No full app build was needed or run for these SQL/doc/test-only changes.

## Live application and verification — 2026-12-02

User approved application to `tmdozaxdvammarxsxjai`. The project API confirmed
that exact reference and ACTIVE_HEALTHY before any database changes.
Applied the exact SQL from commit `f414e08f8818d696e832e220e95f854136566237`
as tracked migration `20261202175827_onboarding_reminder_device_refresh`.
The SQL file's review-only comment records its original preparation status;
this section records the subsequent approved application.

Actual live passes:

- Catalog function body compared byte-for-byte with the reviewed SQL: exact match.
- SECURITY DEFINER, VOLATILE, empty search_path, six named arguments and text result confirmed.
- Effective EXECUTE: authenticated yes; anon, PUBLIC and service_role no.
- Rolled-back SQL role probes: anon and service_role calls denied at the function
  privilege layer; authenticated without a JWT identity raises not_authenticated.
  These are role simulations, not authenticated REST calls.
- All 16 previously existing reminder/owner function definition hashes and ACLs
  match the before snapshot. All five reminder tables retain their RLS/ACLs.
- Rollout remains disabled. State, devices, deliveries and test-account tables
  each remain empty. No real users or fake transactions were inserted.
- Migration history confirms the version and name above.

Security advisors flag the intentionally authenticated SECURITY DEFINER endpoint
([advisory explanation](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)).
This is the reviewed access design: no direct table grants, auth.uid() checked
before inputs/data, and every account/device write restricted to that identity.
No unrelated advisor findings were changed.

Not performed: authenticated REST success, simultaneous sessions, native permission
or token callbacks, APNs delivery or TestFlight. The earlier 38 isolated checks
remain distinct from this live catalog/role verification.

No edge functions deployed, no cron/secrets configured, no rollout changes,
no enrollments, no UI changes, no builds, no merge or publishing. Sender draft
PR #2 remains independent. The eventual app must handle endpoint errors without
falling back to enrollment.

Rollback is dropping this exact new signature after removing its app callers;
no table or data rollback is required.
