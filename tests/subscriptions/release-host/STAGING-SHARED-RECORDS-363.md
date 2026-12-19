# SOLAPATH · Shared records and session closure

December 19, 2026 · Build 363 remains the existing phone test. The work below used Staging V2 and disposable test services. Public checkout remains off.

## What changed on Staging V2

Migration `20261219194450` added the 16 missing storage tables from the reviewed deletion manifest with row security enabled. No policies, client or service-role grants, sequence privileges or unvalidated constraints were added on these new objects. The storage check found no installed data-deletion or session-closure procedure. The hosted exercise used the data removal body inside an aborted transaction with synthetic users and a fixed negative audit key. It did not delete a login or deploy a customer endpoint.

| Check | Result |
| --- | --- |
| [Storage rehearsal](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50531238384) | Rolled back all 16 tables in isolation. The hosted script rejected the wrong project. |
| [Storage postflight](staging-closure-storage-check.sql) | 59 of 59 direct tables, 3 of 3 related tables, 72 checked fields and 16 expected relationships matched across the catalog checks. |
| Row counts at 1:57 p.m. Central | All 16 additions empty. The same counts on 100 existing tables totaled 6,413 records before and after. These checks compare counts only. |
| [Billing monitor](staging-subscription-alert.sql) | Quiet, billing disabled, no new reviews. The three existing refresh reviews and six quarantined notices remained. |

## Ask and Family

[Withdrawal rehearsal](staging-withdrawal-trial.mjs) · [Combined data removal](staging-closure-trial.mjs) · [Temporary comparison](staging-ask-closure-comparison.mjs)

- During an approval lapse, only the correct adult could withdraw. Reapproval alone did not restore the old seat. A new invitation and acceptance restored shared access. Both sessions showed 44 of 50 uses left for the invited adult. The purchaser had 50 of 50. These are test limits. The fixture simulated independent review.
- When the buyer’s profile was removed, the other adult took over the household and kept the shared prayer and private history. The purchase stayed with the original account. Both surviving sessions returned Free with zero uses left because earlier requests had reached the Free limit.
- With the buyer’s Auth session still present, the installed Staging service routine returned Family and allowed a reservation after profile removal. This was a database call in a rollback exercise. It does not establish that the app could get an AI answer. No provider was contacted.
- Transaction-local copies of the [candidate procedures](customer-closure/ask-profile.sql) checked for a profile before showing the balance or reserving a use. The valid buyer could reserve one use. Both basic and advanced attempts after removal failed, with the counter still at one. Both surviving sessions stayed capped. The temporary functions used operator permissions and were rolled back. The disposable stack separately checks service-role access.
- Keep the installed routines on hold for release until the reviewed changes are integrated with the service, stale-session handling and confirmed limits. Check overlapping reservations and closure under load. Verify the actual signed app and provider path with authorized accounts.

## Shared records

[Read-only counts](customer-closure/shared-links-check.sql) · [Proposed foreign keys](customer-closure/shared-links.sql) · [Deletion test](customer-closure/shared-links-local.mjs) · [Circle invitation test](customer-closure/circle-owner-local.mjs)

The Staging rollback trial removed private chat, memories and the rate counter, retained the other adult’s data, and recovered from a forced interruption. Five links to the removed profile survived. The disposable comparison reproduced all five, then cleared all five while keeping the five shared rows. An interrupted deletion restored the original links. Reattaching the former owner failed.

| Link | Proposed handling |
| --- | --- |
| Circle owner | Clear the link without appointing a new owner. Keep member rows. |
| Accepted Circle invitation | Clear attribution while retaining the acceptance time, so the invitation stays used. |
| Church group leader | Clear the leader without transferring authority. |
| Accountability partner | Clear the partner ID. Review whether the remaining person’s opt-in should also end. |
| Encouragement recipient | Clear the recipient ID. Separately review the sender’s retained text. |

**Open regular database finding.** A read-only count found three circles with owner IDs absent from profiles and Auth. None had a matching owner membership with a profile. One had members and one had an unused, unrevoked invitation with no elapsed expiry. These counts do not identify the cause, prove the invitation would work or establish that the same circle met both conditions. No real invitation was opened or used. No production record changed.

The isolated invitation test used the reviewed repository functions, which matched the regular function bodies after whitespace normalization. It withheld both preview and acceptance when ownership was missing, the role was absent, or the inviter no longer matched. A valid owner invitation worked once. Existing peer membership survived.

**Before rollout** review ownership and retention with the app owner. Privately investigate the outstanding invitation and disposition of the three circles. Do not assign ownership or remove shared records automatically. The five proposed constraints use deferred historical validation (`NOT VALID`). Resolve historical mismatches, validate each constraint, and review null handling in client types, exports, joins, permissions and recovery. Rehearse simultaneous closure, invitation acceptance and retries. The two newly nullable fields and invitation handling are proposals only. Recheck the real Auth deletion, independent recovery record and device cleanup.

## Release materials

The signed-out help candidate allows 12 seconds for link opening and offers the Safari address if the app cannot confirm it opened. In the test, a late result could not change the next attempt’s error. The timeout does not cancel a native browser request. English and Spanish review copy explains that a historical approval can remain visible without conferring access. The approved, monitored billing contact, public wording, signed device, product screenshots, reviewer access, business checks and submission remain open.

## Verification

[Family and help](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50531435225) · [Shared records](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50532066799) · [Invitation checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50532337088) · [Integrated candidate](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50532903917)

All 12 jobs passed. The integrated run checked [this source](https://github.com/rodriguezdiego326-max/the-way-app/tree/d982df7d14e4ca0ddca1f8e6e927b2977efb0060). An [earlier test run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50532659380) expected three uses in a two-use local Free fixture. The corrected control verifies that the stale session can spend the last use and the next request hits the limit. With the proposed guard both logins are denied and the counter stays at one. No plan setting changed. The [comparison generator](staging-ask-closure-comparison.mjs) used only session-local copies of the proposal on Staging. No signed build, paid Codemagic run, Apple change, production deployment or public page update was made.
