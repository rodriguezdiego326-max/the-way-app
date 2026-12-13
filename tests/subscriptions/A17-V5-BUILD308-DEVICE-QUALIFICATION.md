# Build 308 v5 export and controlled cache qualification

December 12, 2026 · Central time · Final server check at 11:13 p.m.

**The bounded Build 308 export and controlled cache sequence is complete.** This result combines independently checked files, the owner's reported iPhone actions, signed-build correlation and a final read-only server check. Full A-17 and production release readiness remain open.

The installed staging package is **0.3.1 (308)**, bundle `com.rfgforge.solapath.staging`, from candidate `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66`. Its five export modules match hosted-qualified Run 113 source `02fe3179256d5b431a48a383039aab3326dc910b`. The [delivery record](../../docs/staging-build308-owner-delivery.md) retains the single signing run, package verification and one owner-only TestFlight delivery. No further build or upload was needed for phone qualification.

## Checked phone evidence

| Check | Result and evidence |
| --- | --- |
| English account A export | Exact independent comparison: 62 categories, 4,078 records, including the over-1,000-record categories |
| Account B isolation | Exact independent comparison: 62 categories, 61 records; owner confirms A's prepared export cleared before B's request |
| Spanish account C export | Exact independent comparison: 62 categories, 62 records, including permitted shared-family data; owner confirms Spanish labels and B's prepared export cleared |
| English and Spanish cancellation/retry | Owner reports both PASS after dismissing the share sheet, retrying Save to Files and reopening the saved JSON |
| Home Screen return cleanup | Validated report: two synthetic export-shaped files before, zero after; same WebView and background transition observed |
| Restart cleanup | Validated report: two synthetic export-shaped files before, zero after; different WebView |
| Unrelated files | Independent Cache and Documents controls survived both reported observations |
| Final phone state | Owner confirms “Finished — signed out” after the instructed Finish check |
| Final server state | Three fixture users; zero sessions, refresh-token rows or MFA factors; exact fixture/data/schema verifier PASS |

All three exports matched the separately reconstructed expectations, complete manifests, allowed fields and values, counts and exact serialization. Expectations were reproduced before reading the device files, with all six packet-review hashes matching the original installation. The raw exports remain private. The [sanitized evidence record](evidence/A17-V5-BUILD308-DEVICE-QUALIFICATION-2026-12-12.json) retains file hashes, byte lengths, original validator outputs, owner-reported observations and the independent server result.

The cache report passed exact source/build, canonical schema, ordered lifecycle observations, timestamps and control-file checks. Its 1,224 bytes have SHA-256 `e4c9adbce6416965dda4e59ea06870934f41a189fbb280b765bd48264a77d714`. The resume observation occurred at 11:10:18 p.m. Central, restart at 11:10:41 p.m., and report saving at 11:10:50 p.m. Its identity matches the retained signed IPA, signed receipt and final delivery receipt, whose hashes were rechecked. All five diagnostic/verifier source files match the signed candidate. The diagnostic does not invoke the cleanup function being measured.

## Independent final server check

After the owner confirmed completion, the exact retained read-only verifier passed again against Staging V2. Its SHA-256 is `b82e6a167c4c75bc8cc8aa1942016c833e0d157fdc32bc027e3234e1e96b5e14`. It verified all 3,176 preserved application rows and all 1,045 inactive billing fixture rows, schema/authority constraints and disabled release controls. The separate Auth inventory completed at `2026-12-13 05:13:39.66113+00` and returned three users, zero sessions, zero refresh-token rows and zero MFA factors. These were read-only checks; no data was deleted or reseeded.

## Scope and next milestone

The report is controlled synthetic-file evidence correlated with the owner's iPhone and verified signed build, not cryptographic hardware attestation. File equality alone does not prove Auth or every UI behavior. No independent video or filesystem observation was made after Finish check, and the simulator's fault-injection cases are not relabeled as physical-device tests. Provider/backup disposal, actual StoreKit purchases and retention schedules are not established here.

The next milestone is to refresh the remaining export-coverage and retention review using this qualified 62-category / 488-field v5 baseline. The 89 other relation reviews, six non-relational scopes, 15 retention decisions, A-03 expiration attribution, genuine StoreKit purchase/restore/lifecycle qualification, recovery proof and product/rights/privacy decisions remain open. Full A-17 and public release remain blocked.
