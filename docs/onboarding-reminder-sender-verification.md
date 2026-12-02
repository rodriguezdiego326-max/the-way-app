# Onboarding reminder sender: deadline verification

Continues the unfinished sender work present on main at c0c21ac. This change
prepares code for review; it does not deploy or enable reminders.

## Behavior

- Extracts the production RPC/APNs adapters so tests exercise the actual code
  used by the Deno entry point, with a real Supabase 2.57.4 client and mocked fetch.
  Runtime import and TypeScript type resolution now reference the same version.
- Caps claim/authorize/APNs/record at 10/5/10/5 seconds, further limited by the
  remaining pass budget. Timers are cleared on settlement, expired/invalid
  budgets never start a request, and the same abort signal reaches fetch.
- Bounds response-body reads and signing awaits as well as HTTP requests.
  WebCrypto itself is not cancellable; its late result cannot start a send.
  Cancellation cannot undo a database commit or an APNs acceptance.
- Uses a monotonic clock for the conservative 105-second pass budget, measured
  before the claim request. Existing before/after-authorization lease checks
  remain. A timed-out claim is not immediately repeated.
- Treats ambiguous transport outcomes as unknown. Recording failure never
  retries the send; the database lease and retry policy remain authoritative.
- Rejects malformed/oversized/duplicate claim batches and authorization results
  that are not exactly one valid row. Validates token, environment, language,
  and registration version against the reviewed database contract.
- Restricts refusal codes before they become log text or aggregate response
  keys. Unknown error text is not preserved. Existing four-argument activity
  calls to the shared APNs transport remain supported without a deadline.

## Verification actually run

```sh
./node_modules/.bin/tsc -p supabase/functions/push-onboarding-reminder/tsconfig.json
node --test scripts/test-onboarding-reminder-dispatch.mjs scripts/test-onboarding-reminder-hardened.mjs scripts/test-onboarding-reminder-adapters.mjs
git diff --check
```

Targeted TypeScript check passes against installed Supabase 2.57.4 and
@types/deno 2.3.0. The three suites pass 67/67 tests: original dispatch behavior,
lease/privacy tests, and real-client/production-adapter mocked-fetch tests.
The shared APNs tests sign JWTs using a freshly generated synthetic key and
mock every HTTP request. No real credentials or remote services are used.

New adapter coverage includes exact RPC URL/method/arguments, actual abort
propagation, stalled HTTP and response bodies, timer cleanup, late claim and
authorization results, abort during signing, strict response shapes, all three
RPC timeouts, APNs timeout recorded unknown, record timeout without resend,
insufficient lease after authorization, and existing activity transport calls.
Some unfinished tests had faulty clocks/counters and invalid token fixtures;
these now exercise the intended branches and use the real exception class.

## Limits and deployment boundary

No live Supabase REST, Deno-hosted runtime, APNs delivery, true concurrent
workers, or TestFlight device checks were performed. Mocked tests do not prove
those paths. The authorization-to-send race and possible duplicates following
an ambiguous send remain documented design limitations.

No database changes, rollout changes, secrets, cron schedules, enrollments,
UI changes, full app build, publish, or deployment are part of this change.
Rollout must remain disabled through any later deployment and initial checks.
Live test-only sending requires a separately authorized controlled test plan.

If these code changes are later deployed and need reverting, restore the
previous reviewed sender/shared-module bundle and redeploy only the intended
function(s). This change requires no database rollback. Other functions that
bundle the shared APNs file receive the change only if separately redeployed.
