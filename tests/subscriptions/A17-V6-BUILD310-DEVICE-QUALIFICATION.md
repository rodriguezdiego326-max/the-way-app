# Build 310 v6 export and controlled cache qualification

December 13, 2026 · Central time · Final server check at 2:38 a.m.

**The bounded Build 310 export and controlled cache sequence is complete.** All five uploaded export files match independent expectations; the two native cleanup observations match the signed build; the owner confirms the remaining phone actions; and a fresh read-only server check after that confirmation passes. Full A-17 and production release readiness remain open.

The installed staging package is **0.3.1 (310)**, bundle `com.rfgforge.solapath.staging`, from candidate `255215cf770d0d21333559c685870fa0330ba5c8`. Its six export/sanitizer modules match hosted Run 114 source `4757fea46d148690483f87f1140170baf5b14774`. The installation fixture is pinned separately to `933cc4f446fe575dd9326362858900fffdd0d848`. The [delivery record](../../docs/staging-build310-owner-delivery.md) retains the single signing run, independent package comparison and owner-only TestFlight delivery. No new build or upload was needed for phone qualification.

## Checked phone evidence

| Check | Result and evidence |
| --- | --- |
| English account A export | Exact independent comparison: 68 categories / 5,089 records, including over-1,000-record categories |
| Account B isolation | Exact comparison: 68 categories / 68 records; owner confirms A's prepared export cleared |
| Spanish account C export | Exact comparison: 68 categories / 69 records; owner confirms B's prepared export cleared and Spanish labels |
| Spanish cancellation/retry | Saved C retry file exactly matches 68 categories / 69 records; owner confirms cancellation, retry and reopening PASS |
| English cancellation/retry | Saved C retry file exactly matches 68 categories / 69 records; owner confirms cancellation, retry and reopening PASS |
| Home Screen return cleanup | Validated report: 2 synthetic export files before / 0 after; same WebView and background transition observed |
| Full restart cleanup | Validated report: 2 synthetic export files before / 0 after; new WebView |
| Unrelated control files | Cache and Documents controls preserved during both observations |
| Finish and final phone state | Owner confirms Finish check completed, Staging signed out, and original SOLAPATH still opens normally |
| Final staging server state | Exact schema/fixture verifier passes; 3 test users and 0 sessions, refresh-token rows, MFA factors, active app roles or active family eligibility |

All initial and retry files passed the unchanged source-bound validator for exact category/schema manifests, permitted field shapes, row values/order, account exclusions, canonical serialization and timestamps. A/B/C expectations were prepared at `2026-12-13T07:35:15.497Z`, before receiving any Build 310 export. All seven packet-review hashes and six collector identities were matched before comparison. The [sanitized evidence record](evidence/A17-V6-BUILD310-DEVICE-QUALIFICATION-2026-12-13.json) retains the original validator outputs, expected-file and uploaded-file hashes, byte lengths, timestamps and evidence boundaries. Raw records and private file links are not published.

The Spanish retry matches the initial C payload, consistent with retrying a prepared export. The English retry has a later export timestamp and the same expected account records. The owner's final **“All three PASS”** confirms both languages' cancellation/retry behavior, Finish/signed-out state and original-app availability. These are owner observations, not an independent screen recording.

## Controlled cleanup and signed-build correlation

The original 1,224-byte report has SHA-256 `9e60f67d9a5a9e9f0051f13fd62bbea90493137a07ad457b03f6d896185995bc`. Resume was observed at **2:28:37 a.m. Central**, restart at **2:28:48 a.m.**, and the report was saved at **2:28:56 a.m.** It passed exact source/build identity, canonical schema, ordered observations, timestamps and control-preservation checks.

Before reading the report, the expected identity was bound to the signed IPA, signing receipt, independent package comparison and final delivery receipt. The retained IPA hash was recomputed and all seven validator/observer/lifecycle source files matched the signed candidate. The diagnostic observes cleanup performed by the app lifecycle; it does not call the cleanup function it measures. The report is correlated with the owner's installed app and retained signed package, not cryptographic hardware attestation. Finish occurred after report saving; its completion is owner-reported.

## Final read-only server verification

After the owner's final confirmation, the retained verifier ran with an added count-only observation in the same **repeatable-read, read-only transaction** against Staging V2. The base verifier hash is `897605321a091d89b119dcccb36aba07e471185d7da1815f01fd7f950928c9b5`; the 164,474-byte combined query hash is `74a7fbed468d52596fd2031839bc8b913417854be9dab53260909d3d60c61f45`.

At `2026-12-13 08:38:09.497375+00` (**2:38:09 a.m. Central**), the guards and inventory passed together: **69 preserved relations / 4,221 prior rows**, **1,014 v6 synthetic rows**, reviewed schema/function identities/permissions, disabled release controls, inactive synthetic app roles and expired/revoked invitations. The inventory returned **3 users and zero sessions, refresh-token rows, MFA factors, active app roles and active family eligibility**. Earlier checks at 12:15 a.m. and 2:31 a.m. remain historical observations. No data was deleted or reseeded, and no server sign-in was initiated by the agent.

## Scope and next milestone

This closes the v6 **68-category / 517-field export and controlled cache** phone sequence. It does not establish a full app regression, every failure path on physical hardware, account-wide erasure, provider/backup disposal, retention schedules or genuine StoreKit purchase/restore/lifecycle behavior. The original file validators' `NOT_ESTABLISHED` hosted/device fields are preserved; the aggregate qualification combines separate hosted, signed-package, device-file, owner-observation and server evidence.

The next bounded work is a restricted former-household invitation subject response using this qualified v6 baseline. The current collector includes only current-household issuer/acceptor history. A safe extension must exclude invitation codes and other participants' identities, preserve cross-account and revoked-parent boundaries, and be qualified separately. It does not approve a retention period or disposal policy.

The other **69 subject-response candidates**, **four contributor cases**, **six store/provider scopes** and **15 retention decisions** remain open. A-03 expiration attribution, genuine Apple purchase/restore/lifecycle tests, recovery proof and product/rights/privacy decisions remain separate release gates. Build 308 retains its historical v5 qualification; it is not the current export scope.
