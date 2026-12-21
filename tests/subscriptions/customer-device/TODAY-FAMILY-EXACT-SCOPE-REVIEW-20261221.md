# Today + Family scope successor — review only
Baseline: exact Build 365 transport 26addcb59699e0372bf95d5ba0713b0f8fdf4953.
The review module intentionally requires new mandatory dailyFamilyScope:
30-minute maximum local expiry, exact day, fixture UUID to 1–4 approved
passage references, and explicit fixture household-to-owner mapping.
It inherits the original verified Auth response and token/epoch checks.
This is client-side defense in depth, not server authority, and is not yet wired
into the device packaging/config tooling. No host or application branch changed.

Reviewed pinned actual TodayStorage request shapes: user_id and walk_date
exact GET, create pending POST with 7 exact fields and select=*, confirmed 23505
conflict followed by read, no automatic repeat on uncertain write. Only the
defined fixture current day is permitted; memory/recent-history mode is
intentionally excluded, so use a memory-disabled fixture for the first test.
A known offline WEB/RV1909 reference must be approved against the actual
locale recommendation for the exact day; do not send an arbitrary passage
or change the app recommendation to force a test pass. The first read may
also start from a preseeded reviewed reference. Direct editing/check-in and
recent read require separately reviewed scopes.

Reviewed FamilyAccountEngine exact pending invitation SELECT fields, family
predicate, null accepted/revoked and created_at descending. Owner mapping
must come from server-verified synthetic memberships, not user or cached
input. Do not send or store real invite codes in evidence. Non-owner,
foreign and broadened queries refused; direct invite writes, paid status,
paid review, and all new commerce endpoints remain denied. Existing actual
Staging family invitation RLS passed separately (13/13 rollback). Today
walk RLS narrow grant/rollback 11/11; grants still absent after rollback.

Node 24.24.0 focused 14/14 mocked transport tests: scope, own exact GET/POST,
null, account/day/recent and query duplicate exclusion, unbound fixture,
malformed insert, foreign result, uncertain/no automatic resend, unique
conflict read, owner/adult/foreign lists, bad invitation response, write and
commerce refusal, in-flight expiry. No live network, signed identity,
UI/device, actual DB change, quote attribution, or real paid seat claim.

Before packaging or delivery: require fresh server-bound scope with a
verified short-lived real signed account pair, reviewed exact migrations
and rollback of any new grant, active session and account binding, exact
new fixture manifest and native/package guard changes, intended host
selection and route integration. Do not reopen expired Build 365 or
provider-test scope. No new provider/Codemagic expense authorized by this
review. Never enable release or checkout here.
