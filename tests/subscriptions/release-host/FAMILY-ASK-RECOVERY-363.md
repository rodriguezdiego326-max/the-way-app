# SOLAPATH · Family approval, Ask recovery and trial terms

December 19, 2026 · Candidate branch · Public release remains on hold

[Source](https://github.com/rodriguezdiego326-max/the-way-app/tree/728fb7c358562636afc54501223c376208b2718e) · [Combined test run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50529836405) · [Earlier download and recovery run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50529303729)

All 12 jobs passed in the combined run. The disposable regular-layout test made 84 requests and the Staging-layout test made 82. Each accepted 33 and checked a revoked session separately. These totals include intentional denials. The run also passed 796 privacy checks, 334 client checks, 13 Family panel checks and 512 simulated native cases. Some suites overlap. The customer packages were unsigned and the provider was simulated.

## Ask · Coordinate the service and database changes

The regular service still runs version 84 of the Ask function. The December 19 read-only inventory covered 24 regular and 11 Staging Edge functions. This was the only function whose returned source directly named the rate table. It uses a broad read, does not confirm that the counter write succeeded and can allow a request on a storage error. The regular database also has an account deletion routine that removes the subject’s counter. No other matching routine text, custom table trigger, incoming foreign key or dependent rewrite rule was found. The scan cannot rule out dynamic SQL, external clients, omitted dependencies or later versions.

The [writer inventory](https://github.com/rodriguezdiego326-max/the-way-app/blob/728fb7c358562636afc54501223c376208b2718e/tests/subscriptions/release-host/ask-rate-writers.sql) confirmed a UUID primary key on the regular table. Staging uses the account and endpoint pair. Running only the Staging test missed a compatibility requirement. With the regular table layout and restricted permissions, a local REST read succeeded but the returned update failed. Giving only the service permission to read the row key restored a one-row response. The request still asks for the balance alone. A separate test with a low initial token balance hit the short-term limit before the Family denial check. The final test uses 19.123456 starting tokens to exercise fractional precision. The first billing denial already created the short-term counter, so the rehearsal updates that row before pausing instead of trying to create a duplicate. A denied request can affect this short-term control while daily usage stays unchanged.

1. Before any hosted change, repeat the [permissions](https://github.com/rodriguezdiego326-max/the-way-app/blob/728fb7c358562636afc54501223c376208b2718e/tests/subscriptions/release-host/ask-service-readiness.sql), [ownership](https://github.com/rodriguezdiego326-max/the-way-app/blob/728fb7c358562636afc54501223c376208b2718e/tests/subscriptions/release-host/ask-ownership-preflight.sql) and [preservation](https://github.com/rodriguezdiego326-max/the-way-app/blob/728fb7c358562636afc54501223c376208b2718e/tests/subscriptions/release-host/ask-rate-preserve-readiness.sql) checks. Regular has five linked records and one older anonymous entry. The six grants still need review. The chats were internally consistent but lacked both ownership keys. Staging has the keys. It lacks the noncommercial retrieval cache and the intended Ask and Memory endpoints.
2. Keep the preservation change paired with the updated function. Pause new Ask requests and drain the old writer before changing permissions. Verify the owner read and session changes separately. Do not deploy the table script on its own. Confirm retention for the anonymous entry and confirm that all writers have been identified.
3. Use two disposable accounts to test creation, update, denial while writes are paused and resumption. Verify the exact balance, daily use and audit totals through independent reads. Check that neither client can read the row ID and that the service cannot read the generated profile link or creation time.
4. On an unexpected result, keep requests paused. Preserve the six-place balances and the restricted permissions. A transaction can roll back before commit. After fractional writes, a return to two places can change balances. The rehearsal does not authorize a precision downgrade or a return to the earlier permissive writer.

## Family · Expiration and withdrawal

An expired approval can leave an accepted seat in place. The customer panel now offers both a new review and deliberate withdrawal to either adult in English and Spanish. The warning explains that renewed approval can resume sharing, while withdrawal ends the arrangement. A new invitation and acceptance are then required. The second confirmation can be cancelled. The panel tests cover both roles and duplicate taps.

The signed-in local test expired the recipient's approval, withdrew it, moved the synthetic request past the cooldown and required a separate reviewer with a second factor. The old invitation failed. A new invitation remained inactive until accepted. The seven uses already spent stayed spent. The synthetic limits differ from the hosted settings. The eligibility decision, purchased period and provider reply were simulated.

## Privacy · Review records in the extended download

The subject’s record said approved while the current access check said expired. The exported end time explained the difference. Only the subject could withdraw. After withdrawal, the request showed withdrawn and the earlier review decision remained. The current eligibility period was gone. Closing the reviewer’s account cleared its attribution and left the subject’s export unchanged. Closing the subject’s account removed the request and decision from the disposable database. A third account received no review rows. The [worksheet](https://github.com/rodriguezdiego326-max/the-way-app/blob/728fb7c358562636afc54501223c376208b2718e/tests/subscriptions/APP-PRIVACY-REVIEW.md) describes the hosted checks.

At 1:26 p.m. Central, Staging had 45 of 59 direct tables, one of three related tables and no complete closure procedure. All 22 Family routines matched. The Staging membership read returned Free for an expired period and no shared access. The unrelated synthetic subject received no membership. The operations check found no active periods awaiting an account or device receipt. This check is separate from the regular Build 363 renewal test.

## App Store · Verify the duration the customer sees

If Apple returns an eligible free trial for one period with a known duration, Membership can show its duration and renewal price in English and Spanish even when the trial differs from seven days. The separate Sandbox diagnostic still checks the proposed seven-day offer. Ineligible accounts and paused checkout receive no promotional promise. A zero-length or multiple-period trial cannot proceed through the customer native comparison.

The [review draft](https://github.com/rodriguezdiego326-max/the-way-app/blob/728fb7c358562636afc54501223c376208b2718e/tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md) distinguishes a lapse from a withdrawal. Actual offers, screenshots, review accounts, Apple agreements and customer-device verification remain open. No offer, price, listing or public policy was changed.

## Signed-out navigation

The desktop browser followed [Support](https://solapath.app/support/) → [Delete your data](https://solapath.app/delete-data/) → [Privacy](https://solapath.app/privacy/) → [Terms](https://solapath.app/terms/) → Support. All four destinations opened without signing in. Support sends ordinary reports through the app. The email action is specifically for deletion. There is no verified signed-out billing route in that flow. The public pages still need to explain subscription cancellation, purchase recovery and the retained purchase link. No message was sent.
