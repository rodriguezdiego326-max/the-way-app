# SOLAPATH iOS app privacy review

December 18, 2026 · Proposed answers for the subscription candidate · Internal review only

**Hold submission.** The public [privacy policy](https://solapath.app/privacy) and [deletion instructions](https://solapath.app/delete-data) describe a minimal deletion audit. In the local deletion run, removing the Auth account left the original account identifier attached to the purchase. A new account using the same email and the adult who inherited the household both failed to claim it. The retained purchase needs a stated purpose, duration, access restrictions and a tested support route. The owner still needs to decide those terms. No production purchase or personal data was used.

## File verification before sharing

On a signed device, use synthetic records for both the account and recording downloads. Check that the native write and file information return the same local file URL. Confirm that reading the temporary file as UTF-8 preserves the text, including accented characters and emoji. Measure peak memory and response time near 25 MiB. The comparison briefly needs another copy of the JSON. Check cancellation before sharing, cleanup on reopening, and the separate recovery instructions in English and Spanish. Keep all file contents, paths and account identifiers out of review screenshots and logs.

## Chat history and Memory

The candidate saves a question before asking for an answer. With permission and Memory on, the app supplies the open chat ID to the [retrieval service](../../supabase/functions/memory-retrieval/index.ts) so the title does not count as prior evidence. Other active titles can match. New searches skip archived titles. The open thread’s recent messages and separately saved memories have their own controls. Archiving does not recall an earlier request, clear an existing download or delete messages. Verify the deployed service and signed app together, including after a Family member leaves. Use synthetic topics only.

## Interrupted requests and erasure

In the [lost reply test](release-host/question-across-plans.mjs), the signed-in adult saw one fewer request in Membership after an answer failed to reach the client. The question remained in the adult’s private history. The server had generated an answer, while the chat had no saved reply. The two application logs omitted the synthetic personal markers. Confirm provider and infrastructure logging independently.

The [deletion test](release-host/deletion-local-auth.mjs) distinguished four outcomes in a disposable environment.

| Record | Observation | Required follow-up |
| --- | --- | --- |
| Pending question, archived exchange and saved memories | App-data cleanup removed all three, including the disabled memory. The other adult’s copies of their own records stayed intact. | Confirm behavior on the intended service and on the device, including offline copies. |
| Account-linked daily usage | Still present after interrupted login removal. Gone when the retry completed. | Define the response to stalled closures and verify completion before reporting account deletion. |
| Usage events and deletion audits | A synthetic usage event without an account or session key persisted. Two committed cleanup attempts produced two audit entries limited to ID, event, time and app version. | Review correlation through time and provider logs and approve the retention period. Count completed closures separately from cleanup attempts. |
| Purchase history | The original purchase binding persisted, and a replacement account with the same email did not inherit it. | Approve the minimum proof, retention limits and recovery process before publishing support instructions. |

The [Staging catalog comparison](release-host/deletion-catalog.mjs) identified missing deletion dependencies. These results cannot support a claim of hosted deletion, backup erasure or anonymous diagnostics. The [retention register](staging-export/retention-proposals-v5.json) remains provisional.

## December 19 withdrawal and retry evidence

The [hosted exercise](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50455665631) invoked the candidate Memory reader inside a temporary Staging function. Two empty profiles with three logins were used. With permission and Memory on, all seven personal source reads succeeded using the account filter in English and Spanish. Withdrawing consent alone and switching Memory off alone each prevented all seven reads. No content was supplied to an external AI service. The test checks the retrieval decision with empty accounts. It does not establish retention by a provider.

The [database rehearsal](release-host/staging-household-trial.sql) ran the 45 available tables from the deletion procedure in a transaction that was rolled back. Failure before completion restored the disposable holder's data. A retry and a repeated cleanup preserved the second profile, household ownership, chat, Memory, usage records and Personal Plus plan. Fourteen direct dependencies including the audit table, two related tables, the deployed deletion procedure and its customer endpoint remain outside this Staging result. The hosted test excluded removal of the Auth account by the customer endpoint and device erasure.

## December 19 signed-in Staging checks

Two disposable profiles and three logins passed [hosted checks](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50452457751). Consent and Memory settings followed the account across logins. The other profile stayed separate. Both users could export their own version 1 data and neither could request the other's download. A signed-out client lost access while the second login kept it. Administrative removal ended that remaining download access and left the other user's export working. No question went to an AI service.

The temporary household used seeded memberships and no independent approval. A pending review could be withdrawn only by its requester. Removing the adult ended access to that membership's review. The [runbook](RELEASE-CLOSURE-RUNBOOK.md#december-19-hosted-consent-family-review-and-exports) separates fixture cleanup from in-app deletion. These checks cover neither the optional 72-category export on a device nor erasure of purchases, device copies, provider records, logs or backups. Keep the proposed answers under review.

## December 18 hosted comparison

The [two-service report](release-host/regular-service-comparison.mjs) found an empty temporary transcription bucket in each project. The regular backend contained four nonempty public help objects. Staging held no files. This was an inventory of Storage metadata. No file contents were opened and device recordings, provider copies, backups and downloads remain separate.

The [isolated restore](release-host/storage-local-auth.mjs) captured four synthetic files before deletion. Two accounts shared a job identifier. A terminal entry suppressed the two deleted parts for its owner even when an outdated active list included them. Missing disposition data and damaged bytes stopped recovery. Retrying after the first file and replaying again restored just two allowed files, with identical lengths and digests. Before a real recovery, establish a trusted record of deletions outside the backup, reconcile the current account state and confirm backup expiry. The trial used an in-memory manifest and a separate private destination.

The regular service had the expected deletion fields and a known indentation-only variant of the reviewed routine. Its subscription schema still differs. Confirm the regular release's actual handling of ownership, rate limits and usage after integration. The separate Staging service now requires an active session for profile access. Its app-facing chat and memory tables retain the restricted export permissions. No hosted account was erased.

## Review an interrupted Ask download

[Offline checks](release-host/offline-account-download.test.mjs) use the candidate’s account and billing readers with synthetic records. The fixtures supply the balance, seat state and usage independently. They check what the client returns, without verifying how the server computes those values.

For the signed candidate, use disposable review accounts and keep the following checks separate from the grace tester.

| Review case | Expected result |
| --- | --- |
| An archived question has no saved answer | Keep the question in its own chat. Compare the same adult’s daily usage with Membership on the same UTC day. A missing reply alone cannot establish whether the request counted. |
| The adult’s approval expires and later resumes | Compare usage before and after the change. The remaining count can reach zero if the free allowance is smaller. Restoring access must not reset usage. |
| Sign out while identity verification or collection is stalled | Confirm the download stops without waiting for the stalled call. Start a fresh export after signing back in. Confirm that only this account’s device cleanup records are present and that the late reply cannot replace the fresh file. |
| Another chat arrives during collection | Every downloaded message must have a matching conversation. A mismatch stops the candidate download. Retry after the chat finishes saving. |
| The household changes hands during collection | Discard the interrupted download. Check the new owner’s personal history and shared prayers on retry. Household ownership alone does not transfer the purchase. |
| Optional answer details contain an unexpected nested object | Retain valid message text, citations and plain warnings. Check that the object is absent from the file. |

Record pass or fail and counts only. Do not attach downloaded files, private chat text, household records or account identifiers to review screenshots. These checks do not establish hosted deletion or a transactionally consistent snapshot.

## Family review decisions in a download

A review decision and the current right to use shared features answer different questions. In the extended export, compare the eligibility end time with the decision date. A past approval may appear after the eligibility period has ended. After withdrawal, check for the withdrawn request, the separate earlier decision and no current eligibility period.

For the hosted rehearsal use three disposable adults. Verify that the subject’s review export omits the reviewer and membership identifiers. Compare it after closing the reviewer’s account and verify that the stored attribution clears. Close the subject’s account separately and confirm disposal of their review records. Confirm the unrelated household receives no review details. Record counts and results only. Keep the retention decision open until the hosted behavior, provider copies and backups are accounted for.

## Closing a Family household

Before publishing, confirm these outcomes on the intended service using two separate test households. Keep the Apple grace tester out of both. The [combined rehearsal](release-host/export-closure-local.mjs) checks these cases with synthetic records.

| Situation | What to verify before telling a customer |
| --- | --- |
| The data transaction fails | The owner can still download their private records. The other adult retains the accepted seat. A failed attempt must never be presented as a completed deletion. |
| Another adult has joined | Confirm a single successor, continuity of shared prayers, members and walks, and removal of the purchaser’s seat. Compare the adult’s own messages, saved memories and daily count. A change of household role during collection should require a fresh download. |
| No adult successor | Confirm removal of that household and its shared prayers. A download still in progress must stop. Check that another household can still download its own records. |
| Records outside the household | Review the owner’s daily count and request limit separately from usage and audit events without an account key. The latter can persist. Review timestamps, provider records, backups and saved copies separately. Apple renewal is a separate customer action. |

The [column and relationship check](release-host/deletion-links.mjs) compares the expected field types and selected database deletion rules. The household owner reference restricts profile deletion. Confirm that ownership changes or the household is removed first. Verify access after a failed attempt and after a completed retry with the actual signed-in service.

## Proposed App Store Connect entries

Use [Apple’s privacy definitions](https://developer.apple.com/app-store/app-privacy-details/) and [App Review Guidelines 5.1.1 and 5.1.2](https://developer.apple.com/app-store/review/guidelines/#privacy). Include partner processing. Check whether off-device data remains accessible beyond the individual request. Reconcile this table against the signed app, SDK privacy reports, deployed endpoint settings and provider retention. Treat missing evidence as unresolved.

| Data | Proposed linkage and purpose | Evidence and remaining check |
| --- | --- | --- |
| Name, Email Address, User ID | Linked · App Functionality. Add Product Personalization to the fields used for tailoring. | [Profile](../../src/lib/types.ts) and account sign-in. The [Ask client](../../src/lib/intelligenceService.ts) omits the actual display name from its profile context. The name may still occur in free text. Confirm any email marketing separately. |
| Purchase History, User ID | Linked · App Functionality | [Purchase ledger](entitlement-storage.sql) associates Apple references and plan history with the original account. [Deletion test](release-host/deletion-local-auth.mjs) checks that ownership survives closure. Do not infer that SOLAPATH receives card details from an Apple purchase. |
| Other User Content | Linked · App Functionality and Product Personalization where used | [Chat history](../../src/lib/ownedAskHistory.ts), notes, prayers, saved study context and household contributions. Private Ask history stays with its author. Check shared and former-household visibility separately. Review messaging fields for Emails or Text Messages if enabled. |
| Sensitive Info | Assume linked for review · App Functionality and Product Personalization | Inspect structured onboarding answers, theological preferences and church associations for explicitly collected religious beliefs. Distinguish those fields from unexpected content a user might type in a general note. Verify each stored field and its purpose. |
| Product Interaction, Other Usage Data | Linked for daily limits · App Functionality | [Daily attempts](release-host/usage-family-api.sql) are per account and UTC day. Verify the separate purposes of engagement measurement and reminders before selecting Analytics or marketing. |
| Device ID | Review as linked · App Functionality | [Push registration](../../src/lib/pushNotifications.ts) uses an installation identifier and token. Check registration, release on sign-out and provider retention. Do not include actual tokens in review evidence. |
| Audio Data and transcript content | Review cloud processing separately · App Functionality | [Audio recovery test](release-host/storage-local-auth.mjs) uses disposable files. Check cloud processing, temporary copies after interruption, expiration and provider handling. An on-device recording alone does not establish off-device collection. |
| Performance Data, Other Diagnostic Data | App Functionality. Linkage unresolved. | [Ask logs](release-host/ask-log-fixture.mjs) omit question text and direct account identifiers in the candidate. Check identifiers, request correlation and infrastructure logs across the whole deployed service before marking data unlinked. |
| Customer Support | Verify channel, purpose and linkage | Review web and email support, dispute handling and any in-app report. Minimize identifiers. Never request passwords, codes or signed transactions. |

**Tracking and third parties.** No tracking determination follows from these tests. Review advertising, analytics, SDK and partner uses across the signed app. Record any cross-service linking or broker sharing separately. The [AI consent dialog](../../src/components/AIProcessingConsentDialog.tsx) names OpenAI in both languages and lists the context that can accompany a question. Verify the same disclosure in the signed build before the user agrees. Test decline, withdrawal and a settings change during a request. A permission change cannot recall a request already sent.

## Copy for the privacy and deletion pages

Hold both drafts until retention and the purchase recovery procedure are approved. Add the actual retention period or disposal criteria before publication. Keep the existing deletion, audit and backup explanations consistent across the app and both web pages.

**English** — Deleting your SOLAPATH account does not cancel an Apple subscription. To stop renewal, [manage subscriptions with Apple](https://apps.apple.com/account/subscriptions). You can continue deleting your account without waiting for your plan to end. If you purchased a subscription, we retain its transaction references, plan history and original SOLAPATH account identifier to prevent another account from claiming the purchase. A new account with the same email does not automatically regain access. For help with an active plan, [contact support](https://solapath.app/support) before deleting. Avoid buying the same plan again.

**Español** — Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple. Para detener la renovación, [administra tus suscripciones con Apple](https://apps.apple.com/account/subscriptions). Puedes eliminar tu cuenta sin esperar a que venza el plan. Si compraste una suscripción, conservamos las referencias de las transacciones, el historial del plan y el identificador de la cuenta original de SOLAPATH para evitar que otra cuenta reclame la compra. Una cuenta nueva con el mismo correo no recupera el acceso automáticamente. Si necesitas ayuda con un plan activo, [contacta a soporte](https://solapath.app/support) antes de eliminar tu cuenta. Evita volver a comprar el mismo plan.

## Support review for a closed account

**Open release issue.** The current public support page directs general feedback through the app. The signed-out deletion email is for deletion requests. The app’s new help button can open the support page, but a former subscriber still needs a working signed-out billing channel. Verify receipt and resolution of a synthetic request before pointing customers there.

1. Distinguish a lost login from a completed account deletion. For a lost login, use normal recovery and the original SOLAPATH account. For a completed deletion, explain that creating a new profile or taking over a household does not transfer the purchase.
2. Direct the customer to Apple’s subscription management page to check renewals. Ask only for the minimum approved support details through an authenticated channel. Do not recommend buying again.
3. Escalate unresolved ownership to the approved reviewer. Never reassign the purchase based only on a matching email or household role. Keep the case open until the support policy specifies how to handle a legitimate returning subscriber.
4. Before submission, run the same case using disposable hosted accounts. Confirm that the original profile is gone, the receiving adult keeps eligible shared records, premium access cannot move without verification and the support team can resolve or explain the outcome. Attach only a sanitized result.

The [15 retention proposals](A17-RETENTION-PROPOSALS-V5.md) remain unapproved. Record the reviewer, decision date, disposal tests and exceptions for each applicable category.
