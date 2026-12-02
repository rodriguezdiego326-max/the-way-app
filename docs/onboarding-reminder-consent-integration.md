# Consent-card prerequisite: refresh without re-enrollment

## Finding

The current `enroll_onboarding_reminder` definition explicitly sets consent to
true and restarts the waiting period after withdrawal. That is correct for an
explicit opt-in. It is unsafe for automatic app resume or token rotation:
a status read can show active consent, another device can withdraw, and a
subsequent enrollment call would restore that consent.

Do not wire automatic refresh to the enrollment RPC. The app-side card is
pending this additive endpoint; this PR makes no UI or live database changes.

## Proposed server contract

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

After this proposed migration is reviewed and applied:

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

Not tested: managed Supabase application or REST sessions, simultaneous
PostgreSQL connections, real permission/token callbacks, APNs, or TestFlight.
The lock-order reasoning is not a claim of a concurrent-session test pass.
No full app build was needed or run for these SQL/doc/test-only changes.

## Application boundary

Review-only SQL in docs; nothing has been applied, deployed, scheduled,
enrolled, sent, or published by this PR. Existing sender draft PR #2 is
independent. This change does not authorize a rollout-mode switch.

If approved later: confirm project `tmdozaxdvammarxsxjai`, apply this exact
file as a tracked atomic migration, verify the new function/ACLs and unchanged
existing objects, and retain rollout `disabled`. The eventual app work must
handle endpoint absence as an error, never as permission to enroll.

Rollback for this additive endpoint is dropping this exact signature after
removing its app callers; no table or data rollback is required.
