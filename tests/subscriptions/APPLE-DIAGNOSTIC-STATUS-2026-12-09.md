# Apple diagnostic status — December 9, 2026

**DTS case 24014448 and StoreKit Feedback FB25797217 remain unresolved. Authenticated Feedback Assistant review is complete. The StoreKit supplement and a separate App Store Server Notifications report are prepared, not submitted, pending explicit filing authorization and attachment completion.** The owner's reply to Linda has already been sent. No duplicate reply is needed.

This record supersedes earlier December 9 statements that the case had only automated acknowledgments. It records evidence preservation and escalation preparation, not successful purchase, notification delivery, or a release decision. The [preservation manifest](evidence/apple-diagnostic-preservation-2026-12-09.json) contains the sanitized machine-readable record.

## Confirmed correspondence

The private mailbox was checked; only event metadata is recorded here. All times below are UTC on December 9, 2026. Linda's incoming timestamp is recorded to the minute; no seconds are inferred.

| Time | Confirmed event | Scope |
|---|---|---|
| 21:13 | Linda's DTS response received | Directed attention to Apple's App Store Server Notifications reporting guidance. |
| 21:21:33 | Owner's reply sent | Existing reply is confirmed; this milestone did not send it. |
| 21:22:16 | Automated acknowledgment received | Receipt acknowledgment, not a technical resolution. |

## Authenticated Feedback Assistant review

The authenticated review reached FB25797217 and confirmed its Resolution field is **Open**. The visible record contains the following historical observations; these are reported device observations, not newly reproduced tests:

| Record date | Visible evidence |
|---|---|
| November 30 | Original report: build 197, iOS 27.3 (24C5049f). |
| November 30 | Second iPhone: iOS 27.0.1 with a different Media & Purchases account. |
| December 1 | Follow-up referencing build 198. |
| December 8 | Follow-up referencing build 272. |

Only two older attachments, Image_01.png and Image_02.png, were visible. The standalone ZIP and six later diagnostic screenshots sent through DTS were not present in that visible attachment inventory. Their presence in email must not be represented as successful attachment to Feedback Assistant.

The available notification-report search returned **No Results Found**. A separate Apple-hosted draft was then saved under Developer Tools & Resources / App Store Server Notifications / Incorrect/Unexpected Behavior, with Sandbox and V2 specified. Its exact occurrence-date field remains blank because the historical request time is unknown. This saved draft is not a submitted report; no new Feedback Assistant report ID or submission receipt has been recorded.

Both submission texts are prepared. File selection failed on both forms, so **no new attachments were uploaded**. Automatic approval review rejected final Submit because it interpreted the existing request as preparation-only and required explicit filing permission. Authorization for both submissions and the diagnostic attachments has been requested and is pending. Complete attachment handling and obtain that authorization before submitting either item; do not infer permission or a successful upload from the saved draft.

## Keep the two reports focused

| Report | Observed failure | Next prepared action |
|---|---|---|
| Existing FB25797217, referenced by DTS 24014448 | StoreKit error 14 during AppTransaction work and unexpected purchase cancellation | Authenticated review complete; obtain explicit filing authorization and finish attachment handling before submitting the prepared supplement. |
| Separate App Store Server Notifications report | Sandbox requestTestNotification returns HTTP 404 / Apple error 4040007 / sanitized reason notification_url_not_found | Existing-report search returned no results and a separate draft is saved; obtain explicit filing authorization and finish attachment handling before submission. Cross-reference StoreKit without asserting a common cause. |

Apple's [DTS notification-reporting guidance, thread 774053](https://developer.apple.com/forums/thread/774053) asks for app identity, occurrence time, notification body, affected transactions when applicable, notification version, and environment. It directs this issue to Developer Tools & Resources, App Store Server Notifications, and Incorrect/Unexpected Behavior. Apple's [Feedback Assistant guide](https://developer.apple.com/feedback-assistant/) calls for one issue per report. The separate report is therefore the prepared reporting approach; it is not evidence that Apple has accepted a second report or linked the failures.

## Preserve the exact standalone native sample

The exact December 8 sent attachment, SOLAPATH_StoreKit_Support_Sample.zip, was recovered and verified without alteration:

- Size: **9,001 bytes**.
- SHA-256: **a70cc4ce401840a66785742aff3e3b10f9e95a7fb3fa34c12ccb402333314876**.
- Immutable source: [637f8b24622b56dcf0113abae2e7fffe9ffd131c, tests/storekit-support-sample](https://github.com/rodriguezdiego326-max/the-way-app/tree/637f8b24622b56dcf0113abae2e7fffe9ffd131c/tests/storekit-support-sample), on the separate codex/storekit-support-sample branch.

Four source/project files inside the archive match that commit byte-for-byte. Paths below are relative to the archive's StoreKitSupportSample directory; the manifest records sizes, SHA-256 hashes, and Git blob hashes.

| Archive file | Match |
|---|---|
| App/StoreKitSample.swift | Exact match |
| App/Info.plist | Exact match |
| StoreKitSupportSample.xcodeproj/project.pbxproj | Exact match |
| StoreKitSupportSample.xcodeproj/xcshareddata/xcschemes/StoreKitSupportSample.xcscheme | Exact match |

The fifth file, README.md, is an archive-only preparation snapshot. Its December 8 statement that the standalone sample had not yet been compiled/run is historical. Later compilation and separately reported device observations belong in a dated external addendum. Changing the original README would change the sent archive and obscure that chronology. Its hash is preserved separately; no claim is made that the README is one of the four files matched to Git.

The sample uses UIKit and StoreKit directly, with separate product lookup, AppTransaction.shared, AppTransaction.refresh(), and scene-based purchase operations. It is distinct from the local SKTestSession simulation harness under tests/storekit-local and from the locked release application. The sample's diagnostic build workflow is separately controlled; preserving it does not enable checkout in the release application.

[Compilation run 48073439664](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48073439664) succeeded for the immutable sample. It checked the pinned files and unsigned Debug/Release compilation, and compiled a disposable device configuration without signing. This proves source and compilation checks only. It does not certify a signed IPA, the identity of an installed app, or a successful physical-device transaction. Owner-reported device observations and private screenshots are separate evidence. The prior locked application's 10/10 device checks are also separate and do not establish Apple recovery.

## Notification evidence and explicit gaps

The preserved **237-byte sanitized failure log** confirms HTTP 404, Apple error 4040007, and reason notification_url_not_found. It does not contain an exact historical request timestamp, raw HTTP error response body, or Apple request/correlation identifiers. Email timestamps are not request timestamps and must not be substituted for them.

No testNotificationToken or delivered signed notification body is available for the failed request, and there is no matching verified receiver receipt. There is no affected purchase transaction ID for this TEST request. Describe those fields as unavailable or not applicable, as appropriate; do not invent them or supply a synthetic transaction as live evidence. The raw error response body and a delivered notification body are different artifacts, and neither is established by the sanitized log.

The diagnostic wrapper is ready for a future explicitly authorized run on the actual Codemagic branch, codex/ios-subscription-hosted-sandbox-notifications, at [34a6bb89c116a6c6af6e0d1f24c7e55b1a61e43d](https://github.com/rodriguezdiego326-max/the-way-app/commit/34a6bb89c116a6c6af6e0d1f24c7e55b1a61e43d). Its 11 offline tests passed and [subscription workflow 48412982395](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48412982395) succeeded on that exact commit. The wrapper adds UTC start/end times, fixed Sandbox/app/endpoint context, and explicit sanitized_summary / rawResponseCaptured=false labels around the existing result. No Apple TEST request was run as part of that preparation. These future timestamps cannot fill the historical evidence gaps, and the wrapper does not capture raw HTTP bodies or Apple request IDs.

## Locked release boundary

The release application's AppleSubscriptionsPlugin.swift was inspected: internalCheckoutCompiled = false and productionCheckoutCompiled = false. This documentation and escalation preparation makes no architecture or payment changes. Production billing, premium enforcement, scheduling, and public distribution remain governed by the existing [release gates](RELEASE-GATES.md).

The original archive and private screenshots, correspondence bodies, addresses, account identifiers, private draft URLs and identifiers, credentials, and raw receipts remain outside Git. This status file and manifest retain only the minimum public-safe provenance and evidence limits. Authenticated review is complete; attachment completion, explicit filing authorization, and any later submission must be recorded separately. Preparation and draft saving are not submission.
