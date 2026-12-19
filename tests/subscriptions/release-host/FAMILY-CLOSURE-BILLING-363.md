# SOLAPATH · Interrupted account deletion and Family checkout

December 19, 2026 · Regular iOS candidate · No release authorization

## Scope

The code is on an isolated branch. No signed build was produced. The checkout tests used disposable Supabase Auth, Edge and Postgres with simulated StoreKit, purchase proofs and device storage. The full account deletion procedure ran only in disposable infrastructure. Build 363 and the Apple renewal watch are separate.

## Findings

| Area | Observation | Remaining check |
| --- | --- | --- |
| 2 · Ask | Losing either adult’s eligibility between saving a checkout reminder and handing off to StoreKit stopped both attempts. A fresh tap after reapproval could cancel normally. Two previous requests remained spent. With a removed profile, the new guard denies a balance read or reservation. | Confirm actual hosted counters, permissions, provider and source decisions, and the signed app. |
| 3 · Family | A forced failure at the last audit write preserved the owner, private data and shared seat. A successful retry promoted the other adult and ended shared access. The original purchase stayed with its buyer. Two sessions on the survivor’s separate Personal Plus plan each showed 44 of 50 left. | Confirm independent eligibility decisions, signed Apple periods, and live operator notification delivery. |
| 4 · Privacy | A repeated request while the first attempt held its lease returned a conflict and wrote no second audit entry. Both logins still authenticated after a forced Auth removal failure, yet the billing session check rejected both. The survivor passed. A second login could finish deletion. | Verify on the intended hosted service and signed devices. Confirm retention and independent recovery evidence. |
| 6 · App Store | [English and Spanish help](https://github.com/rodriguezdiego326-max/the-way-app/blob/14e7412bab34fea91a9406219b4fd1ffdfb4b021/tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md#privacy-and-account-help-for-review) distinguishes unfinished sign-in removal from local cleanup after success. Both paths are checked against the screen labels. | Verify with disposable reviewer accounts, current products and terms, real screenshots and support links. |

## Implementation and limits

The previous billing check considered the Auth user and session alone. The [customer closure SQL](https://github.com/rodriguezdiego326-max/the-way-app/blob/2666fdc8e4e22e5898d777d69e900f43039b98b8/tests/subscriptions/release-host/customer-closure/session.sql) requires the reviewed predicate, a live profile and no unexpired closure attempt. The deletion entry point still verifies Auth separately so it can retry after the profile disappears. This change also denies billing before initial profile setup. It controls new requests that use the session check. It does not cancel work already accepted or establish that every other service blocks profile recreation.

The [combined fixture](https://github.com/rodriguezdiego326-max/the-way-app/blob/2666fdc8e4e22e5898d777d69e900f43039b98b8/tests/subscriptions/release-host/family-closure-local.sql) uses the full deletion procedure with all 59 direct and three related tables present. It checks representative data, including conversations, messages, memories, rate limits, usage logs and concern reports. It does not seed every table. The final SQL rollback restores the isolated baseline. A distinct end-to-end test with a deliberate Auth failure followed by a new confirmed retry records two completed data steps. This differs from overlapping requests, which produce a single audit entry.

Staging V2 still lacks 14 direct and two related tables and the deletion procedure. The connector confirmation expired before the full hosted rehearsal ran. The before and after checks matched across 38 monitored relations and 2,212 records. The staging watch was quiet, with billing off, no open windows and no probes left. No hosted migration or customer deletion ran.

## Evidence

- [Checkout and eligibility checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50522498628) on `c9008927131c`.
- [Initial 18 rollback checks and deletion tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50524065243) on `12661c5ffdc7`.
- [Billing guard and integrated verification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50524269585) on `2666fdc8e4e2`. The expanded rehearsal checks 21 results. The matrix includes the customer and owner builds, 332 client tests, 480 simulated native cases, 788 privacy tests and the disposable service exercises.
- [Bilingual support and review checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50524367563) on `14e7412bab34`. Only draft copy and its tests changed after the integrated verification.

The checks overlap. They measure individual behaviors and cannot establish launch readiness by themselves. No Apple, production, App Store Connect or paid Codemagic action was taken.
