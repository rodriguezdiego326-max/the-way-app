# SOLAPATH • December 19, 2026 • Build 363 follow-up

**Scope** Candidate work only. Build 363 on the phone is unchanged. Public checkout remains off. No Apple requests, provider inference, app distribution or production changes were part of these tests.

## Owner preview and Ask

[Staging V2 trial](./owner-staging-trial.sql) used the exact [owner candidate](./owner-read-candidate.sql) under a transaction with a forced inner rollback followed by an outer rollback. The database started without an installed preview and with empty source and usage fixtures. A synthetic identity used simulated claims with the authenticated SQL role. This tested database policy and behavior. It did not authenticate a hosted owner through the app.

- The four views returned the expected verified catalog, verified source count, combined usage and provider-specific summary. One invalid view was rejected. The anonymous and service roles lacked execution on the public function.
- All six negative cases were denied. These covered a weaker token, a weaker session, an expired session, a missing session, an inactive owner and a non-owner administrator.
- The catalog returned 100 titles, rejected 101 and rejected a title with 51 tags. Only distinct, valid tags on verified chunks appeared. The all-provider summary selected the latest 500 of 502 synthetic attempts. Provider selection applied before sampling. Missing input counts remained unknown.
- Both rehearsals left the same measured baseline. Counts of accounts, sessions, administrators, profiles, authors, titles, chunks and usage logs matched. The 38-relation continuity check matched across 2,212 records. Neither the owner schema nor the public preview function remained. Billing stayed disabled and the alert check stayed quiet.

The regular service still requires the session check and a review of access to six tables. Keep the pilot disabled pending that work, approved source and provider terms, hosted end-to-end testing and owner sign-off. A catalog capacity test does not verify rights or answer quality.

## Family and checkout

In disposable Auth, both adult approvals were tested separately while the simulated purchase period and accepted seat remained valid. Expiry of either approval removed shared access on both adult sessions. The purchaser kept Family. The member's three uses stayed recorded, leaving zero of two Free uses. Renewed eligibility restored four of seven shared uses on the original seat. The test counts are fixtures. The private conversation remained available and the Spanish Deep request was denied while sharing was suspended.

The Membership screen now requests a fresh server check after saving the purchase reminder and before native checkout. A pause, changed plan, changed allowance, missing reminder or offline result stopped handoff. An unchanged selection handed off once. Existing recovery paths remain separate. The app can still encounter a change after the last check, so the server must enforce access at receipt processing.

## Account deletion

The [initial reproduction](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50516704152) produced two successful responses and two audit entries from two logins closing the same disposable account during the other adult's export. The export test now surfaces underlying failures even when the export itself rejects stale data.

The [candidate SQL](./customer-closure/session.sql) and [handler](./customer-closure/index.ts) now require a fresh attempt ID generated inside the service. A private row serializes attempts for the same account across the gap between the database commit and Auth deletion. Role grants, account and session checks precede erasure. The row disappears on successful Auth deletion. A definite Auth API failure permits the matching attempt to release it. After an ambiguous failure, a later request can replace an expired attempt after 90 seconds.

The first corrected run returned one HTTP 200 and one HTTP 409 with one deletion audit. A stale export failed and the new household owner could export the updated view. The closed account's other login lost export, refresh and password access. A separate test confirmed that an incorrect attempt ID could not release another request, a live attempt blocked deletion without changing data, and a stale attempt allowed retry. A deliberate Auth failure followed by a separate retry still records two data operations. The household transfers once. A user registering with the previous email cannot claim the retained purchase.

**Limits and rollout**

- The 90-second window is a candidate choice. Expiry permits replacement. It does not physically delete an abandoned row. Define cleanup and monitoring for unresolved cases, validate timeouts, and include the account ID, random attempt ID and expiry in the retention review. This mechanism cannot guarantee exactly-once processing after an ambiguous timeout and is not a durable deletion record.
- Keep the service and SQL paired. Inventory existing overloads and grants before rollout. The new signature takes a fourth argument. Do not leave a previously granted three-argument path available. Rehearse schema and handler rollback together in an isolated environment. Recheck permissions and outstanding requests before reopening access.
- After a concurrent deletion, a second device may still have local data. Verify sign-out, recording removal, export cleanup and interrupted recovery on signed devices. Confirm the provider backup process and independent deletion journal separately.

## App and release evidence

The English and Spanish screens explain the wait only when HTTP 409 carries the expected pending response. Confirmation clears, the button requires fresh input and the device stays signed in. An unexpected code, conflicting step or inconsistent response leaves completion unconfirmed. The suggested two-minute wait includes a cushion over the candidate lease duration.

- [Eleven checks on the server and checkout changes](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50517745619) passed. They included 322 client checks and 480 simulated Swift cases across 78 identity and period cases, 388 offer comparisons and 14 handoff paths. The disposable Ask test made 80 client calls. Its confirmations and denials used synthetic data.
- [Follow-up with bilingual screens](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50517931505) passed all six jobs, including 788 privacy and recovery tests with zero skips and 35 offline checks. The two responses arrived in the opposite order with the same single audit result. Both default and pilot unsigned app checks passed. The candidate keeps the owner preview disabled by default.
- Review the [cumulative changes](https://github.com/rodriguezdiego326-max/the-way-app/compare/12b72d69ba10524af5f02d6e2b3bc94602aebd6a...23bfdedf4e02229c9d484ac7a8e26d42f931005a) before integration. They are on a separate candidate branch. No signed package or App Store metadata changed.

The launch decision remains on hold. Verify actual storefront prices and available offers, agreements, support delivery, screenshots and dedicated reviewer access. Independent adult eligibility review, verified paid periods, alert delivery and acknowledgment, production access and signed-device behavior still require separate evidence.
