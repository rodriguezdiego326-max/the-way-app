# SOLAPATH · Access during account changes

December 19, 2026 · Technical verification for milestones 2, 3, 4 and 6

[Integrated checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50533896533) · [Source](https://github.com/rodriguezdiego326-max/the-way-app/tree/f1e57900cae7ee4b1248e23de74221448b462281) · [Earlier Staging findings](STAGING-SHARED-RECORDS-363.md)

## What was tested

The [disposable service test](customer-closure/concurrent-access.mjs) used a new synthetic household for each of 15 cases. A second database connection had to be visibly waiting on the first in PostgreSQL. A sequential retry could not pass this check. The test used local roles, synthetic sessions and simulated purchase records. No Apple or AI provider call was needed.

| Action racing a change | Change commits first | Action commits first | Change rolls back |
| --- | --- | --- | --- |
| Buyer asks during account closure | Old session denied | One use recorded until login removal | One use allowed |
| Additional adult asks during buyer closure | Advanced access denied | One use retained on the surviving account | Shared access remains available |
| Additional adult asks during seat removal | Advanced access denied | One use retained with the adult | Sharing continues |
| Member joins while Circle owner closes account | Invitation denied | Existing member stays, owner reference clears | Join succeeds |
| Member joins while closing their own account | Invitation denied | Membership removed with the profile | Join succeeds |

The verified cases kept the surviving adult’s Circle membership and shared Family study. Household ownership moved only when the buyer closed the account. The surviving adult returned to Free after losing the seat. The test checked for a denied reservation while the old login still existed. After synthetic Auth removal, the former login had no session, pending marker or account usage counter. The disposable database was discarded.

The [reservation candidate](customer-closure/ordered-reservation.sql) waits for account changes and rechecks the session, profile and accepted seat before spending a use. The [invitation candidate](customer-closure/circle-owner-local.mjs) checks both sides of the join. Client types now allow the owner and recipient fields to be empty. Production and hosted Staging procedures were not replaced.

The [first rehearsal](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50533616797) stopped at setup because that fixture lacked a Family prayer table. The final test verified a shared study in the fixture’s existing Family walks table. The earlier separate Staging rehearsal covered a shared prayer.

## Hosted comparison

[Rollback-only Staging exercise](staging-ordered-trial.mjs) · [Storage inventory](staging-closure-storage-check.sql)

The temporary procedure denied an expired login within a single transaction. The other login used one advanced request. Seat removal denied another advanced request and preserved the earlier usage. Undoing that removal and request restored 44 of 50 on both sessions. These limits are test values. The Staging comparison ran with operator privileges and session-local procedure copies. It does not verify customer-facing deployment.

The installed Staging routine still allowed a reservation after profile removal while Auth was present. The candidate denied it. Counts across 100 pre-existing tables still totaled 6,413 after rollback. All 16 added tables still had restricted access. The subscription monitor reported no new alerts, with billing disabled. The prior refresh reviews and quarantined notices remain open.

## Signed-out support

[Support checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50533723160) · [Bilingual support draft](subscription-help-fragment.mjs)

The help suite passed 16 tests. The iOS candidate offers a copy button only after a link fails or stalls. Copying requires a tap. The clipboard mock received only the selected public address. It did not receive form values. If clipboard access is missing, refused or still pending after four seconds, manual selection remains available. A late result cannot replace the new link’s help message. A timeout cannot cancel a native clipboard request already in progress.

## Open release decisions

- Reconcile the three existing ownerless circles privately. One has an outstanding invitation. This count does not establish a cause or confirm that anyone used the invitation. No real invitation was accessed or changed.
- Approve how ownerless groups, shared text and partner consent should be handled. Verify client behavior with nullable fields, exported records, retention and recovery. An isolated concurrency test cannot establish the result for all production traffic.
- Review the SQL and privileges together, confirm service integration, then qualify signed-in users, real paid periods and authorized content. Confirm notification and recovery procedures on the intended host.
- Test the approved billing mailbox and native links on a signed iPhone build. Complete product evidence, reviewer access and business checks before submission. Keep Build 363’s separate Apple check and checkout pause unchanged.
