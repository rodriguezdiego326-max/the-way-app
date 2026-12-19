# SOLAPATH iOS • Session permissions, Family access and checkout

December 19, 2026 • Internal engineering evidence • [Candidate changes](https://github.com/rodriguezdiego326-max/the-way-app/compare/93facd9cd1756ab61d54b04f6ea844c65efd4de0...a613ed5a29ebfe7d8ef30c4bbd6924548977698f)

The changes are isolated on a candidate branch. Build 363, Apple settings and checkout were unchanged. Hosted inspection was read-only. The release decision remains on hold.

## 2. Ask SOLAPATH

The [isolated rehearsal](./ask-access-rehearsal.test.mjs) started with the regular service’s table layout and no billing namespace. It tested adding the namespace, the [session functions](./session.sql), the [owner preview](./owner-read-candidate.sql), request counter migration and restricted grants together. It exercised an explicit rollback before committing to the disposable database.

- The rollback removed the new namespace and preview, restored the original client grant and preserved the counter snapshot. The second pass retained the same snapshot.
- The service could verify its session but could not read the owner preview. The simulated owner could read the four permitted views but could not read any of the six underlying tables or call the service-only session check. Banned and deleted accounts lost access. Removing the session stopped the remaining preview request.
- These identities used database fixtures. The separate local Auth job used actual disposable sessions. Neither result establishes a successful regular-service cutover.

### Hosted comparison

[Dependency inventory](./ask-dependencies.sql) · [Session inventory](./owner-read-inventory.sql) · [Ownership check](./ask-ownership-preflight.sql)

| Signal | Regular | Staging V2 |
| --- | --- | --- |
| Billing namespace and active-session check | Both absent | Both present |
| Owner preview | Absent | Absent |
| Ask tables requiring client grant review | 6 of 6 | 0 of 6 |
| Verified catalog entries fitting preview | 42 of 42, including 36 tagged | Empty |
| Existing messages match their chat owners | Yes | Yes |
| Database constraint pairing chat and owner | Absent | Present |

All six regular tables have row-level security. Broad table grants alone cannot establish whether a user can read or change actual rows. The selected schemas showed no dependent views or user triggers on these tables. The scan found references to the usage log and request counter in the existing account deletion function. The function was callable by the service and unavailable to anonymous and signed-in client roles. Its definition matched the repository source after removing leading spaces on each line. The strict byte comparison still reports a difference.

The scan does not cover dynamic SQL, external clients or every writer. Before restricting hosted grants, verify the application and support tools against the narrower access, retain the original grants for rollback, and validate the chat ownership constraint and the session check on the intended service. Confirm approved source rights, provider handling, limits and deployed behavior separately.

## 3. Family

With a simulated paid purchaser and one accepted seat, the member’s independent Personal Plus plan remained active after the member’s eligibility expired. Expiring the personal plan as well left both sessions at zero remaining Free uses. Restoring approval on the original seat restored four of seven shared requests, preserving the three already used. Chat access and the purchaser’s plan remained intact. The limits and approval transitions were fixtures. The test did not establish a live review process or a verified Apple period.

## 4. Deletion and recovery

The [candidate cleanup routine](./customer-closure/session.sql) is restricted to the database operator. It acts only on expired attempt markers. It does not remove accounts or decide whether a deletion finished. It has no public endpoint, no client or service execution grant and no scheduled job.

The disposable test inserted 103 expired attempts and one active attempt. Three calls removed 100, 3 and 0. The active marker, all 103 corresponding synthetic Auth users and the original account remained intact. The synthetic additions rolled back. A separate test checked that a failed Auth deletion can be retried and that the household transfers once.

A second connection held a lock while changing an expired marker to a new attempt. [Cleanup during a retry](./customer-closure/session-race.mjs) skipped the locked row and kept the renewed marker after commit. After the marker expired, exactly one row was removed. The concurrent closure and export test again produced one successful deletion, a conflict response and one audit entry. The successor could export the correct household.

For a future operator run, establish access, cadence, monitoring and the policy for ambiguous outcomes first. The candidate batch limit is 100. A zero result can mean another transaction holds a lock. Recheck after activity settles. The 90-second attempt window and cleanup of expired markers do not replace an independent record for backup recovery. Nothing has been scheduled or installed on either service.

## 6. Membership, review and support

The candidate copies the day and limit displayed on Membership into its checkout checks. If a previously displayed balance disappears, expires, reports an invalid count or no longer matches the daily cap, checkout stops. The existing reminder is cleared for an unsent attempt, both languages explain the problem and Restore remains available. Ordinary use from another login does not block checkout. An offer that had no balance on display still follows the existing optional-balance path.

The local integration changed the server status to paused immediately after saving the reminder. The actual handler prevented native handoff and left no reminder, pending proof or paid record. Simulated monthly and annual changes, lost acknowledgments, wrong-account Restore and the original purchaser’s recovery passed. The four products used stand-in Apple data.

The [bilingual support and review draft](../APP-STORE-SUBMISSION-DRAFT.md) covers changed daily limits, review expiry and concurrent account deletion. No content was published. Confirm actual agreement status, prices, support delivery, localization and screenshots separately.

## Verification

[Combined run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50519029125) passed all 11 jobs. It included 330 client tests, 788 privacy tests, 480 simulated Swift cases, 14 isolated access checks, 37 offline checks and 25 alert and catalog checks. The disposable integration made 80 client calls. Both default and pilot unsigned checks passed. Earlier test failures came from a literal line-break comparison and a source check expecting the old purchase arguments. The corrected checks compare each cleanup result and require the new date and limit fields.

## Source management follow-up

The [static inventory](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50519238813) identified direct source references in the library engine, service diagnostics, source manager, development screens and Ask handler. It found the legacy audit and rate helper names only at their definitions. The inventory covers literal names in selected TypeScript and JavaScript files. It does not prove every caller has been identified or that a particular screen is reachable in a shipped app.

The [source-management component](../../../src/screens/AdminSourceScreen.tsx) now uses the verified, read-only catalog in the opt-in pilot. It shows titles, authors and sections. Editing and passage inspection remain unavailable in that mode. Session changes and backgrounding clear the visible entries. The existing editor checks the returned identifier, status and verification flag after a status update. Failed and unconfirmed updates produce an error.

The [screen checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50519490453) covered English and Spanish, session clearing, refusal without direct table fallback, denied edits, empty responses, wrong-row responses and confirmed edits. An initial test bundle could not resolve an import alias. The corrected build imports the same production parser by its relative path. The four-job follow-up also checked the default and pilot unsigned configurations.

Before rollout, confirm how authorized editors will manage sources after grants change. Keep any legacy administration and development clients that depend on direct access out of the restricted rollout until they are reviewed. No additional write permissions have been requested or granted.
