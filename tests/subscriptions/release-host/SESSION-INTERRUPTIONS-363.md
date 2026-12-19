# SOLAPATH • Session changes before checkout and during export

December 19, 2026 • Central time • [Candidate changes](https://github.com/rodriguezdiego326-max/the-way-app/compare/47279fede0b1e4600b6ea9818f1a97c9617c7f1b...73a4220f77075d0c2dcefa215887decd03c90ee0)

The regular app, Build 363 on the phone, production services, Apple settings and public checkout were unchanged. The only hosted exercise ran on Staging V2 inside a transaction that rolled back. All other scenarios used disposable or simulated environments.

## 2. Ask and the owner catalog

[Screen tests](./owner-source-screen.test.mjs) started a catalog read, invalidated the view, and only then delivered the earlier response. Sign-out, a token refresh and hiding the page each discarded the late title. The pilot showed an access warning and made no direct table request. A fresh read is needed to display the catalog again. These were isolated component tests.

## 3. Family invitation and access

The [Staging V2 exercise](./staging-eligibility-trial.sql) ran with invented accounts, temporary membership rows and simulated subscription records. It did not send anything to Apple. The test used the database functions directly. It did not log in a hosted customer, activate a live purchase or certify independent adult review.

| Scenario | Observed result |
| --- | --- |
| Two logins compete for the final Free use | The first request succeeded. The second could not repeat the spend. The previous UTC day's record stayed separate. |
| Either approval expires before acceptance | The invitation could not be accepted. Restoring approval did not accept it automatically. An explicit acceptance still worked. |
| Either approval expires after acceptance | Both sessions showed zero Free requests remaining. Deep access stopped. The purchaser retained Family. |
| Approval is restored | Both sessions reported 44 of 50 available. Six prior requests remained charged to the daily allowance. |
| Personal Plus overlaps expired shared eligibility | The adult retained the personal subscription and its existing balance. Once the independent term also ended, both sessions showed zero remaining. |

All 10 reported checks passed. An inner abort removed the fixtures, then the outer transaction rolled back. The before-and-after comparison matched across 38 tracked relations and 2,212 records, including the separate usage and purchase counts. Checkout remained disabled outside the transaction. The billing watch was quiet.

The [disposable integration job](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50520869528/job/155885702015) also rejected delayed invitation acceptance from an actual second Auth login after each simulated approval expired. Reapproval preserved the pending seat. The job completed 80 client calls including 33 accepted requests.

## 4. Privacy and recovery

The [corrected export run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50520939039) ended only a temporary login on the server after it fetched household prayers. No local sign-out notification was sent to the exporter. The test used the owner for v1 and an additional adult for v3 and v9. Each download failed closed. The original login retrieved the expected household records, with the account, messages, counter and deletion audit unchanged.

The first v1 test incorrectly chose a non-owner, so the expected interruption never ran. The corrected test checks the interruption itself, the failure of each download and successful retry by the continuing login. The concurrent deletion test again returned one successful closure and one conflict with exactly one audit row. The recovery and deletion jobs passed.

## 6. Membership and Apple handoff

The [customer checkout code](../../../src/lib/customerAppleSubscriptions.ts) now compares the current sign-in credential with the one present when checkout started, immediately before the native handoff when the screen supplied its displayed access. It keeps the credential in memory only. If the sign-in changed while the review reminder was being saved, checkout stops and the app removes that unsent attempt. The customer must review the plan and tap again. A routine token refresh at that point can also require a new tap.

A separate real login for the same disposable account reproduced the interruption. The test verified no purchase sheet, claim, pending purchase, reminder or paid record. After the simulated Apple sheet opened, a credential refresh on the same account allowed exactly one receipt claim and finish. Previous checks for a different account, stale offers, changed terms and unfinished transactions remain in place.

[Final checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50521202421) covered 332 client tests, 480 simulated Swift cases, 23 access and screen tests, 38 offline checks, 25 alert and catalog checks, the privacy suite and both unsigned build modes. The test counts are per suite and may overlap. The earlier corrected export and local integration jobs are linked above.

## Release limits

No new app was signed or submitted. The regular service still requires compatible session checks, chat ownership constraints and a reviewed permission rollout. Content rights, provider terms, independent adult approval, actual billing periods, alert delivery, deletion and recovery operations, support, agreements, prices, reviewer access and signed-device evidence remain open. The scheduled Build 363 read-only renewal check remains a separate task.
