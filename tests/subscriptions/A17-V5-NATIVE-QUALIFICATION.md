# A-17 v5 staging integration and native verification

December 12, 2026 · Central time

**The v5 staging integration and native simulator milestone passes. Build 308 is signed, independently package-verified and delivered to owner-only TestFlight. The bounded physical-iPhone export/cache sequence is complete; full A-17 remains open.** The candidate is commit `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66` on `codex/a17-billing-export-v5`. Evidence is recorded separately so the runnable candidate stays pinned.

The isolated staging app now exports 62 categories and 488 allowed fields, including 12 billing categories. Its five collector files match the hosted-qualified Run 113 source `02fe3179256d5b431a48a383039aab3326dc910b`. Cleanup and lifecycle files match signed Build 296 source `52037ad4b5586e74b3685237d557dadb653f14df`; the two package files match the separately qualified Run 113 toolchain. Earlier Build 305 retains its completed v4/cache qualification.

| Verification | Result |
| --- | --- |
| [Release checks, Run 6](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49062026934) | 605/605 tests across 46 files; clean dependency audit; typecheck, language, 134 Scripture assets and web build pass |
| [Native checks, Run 9, attempt 2](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49062026929/attempts/2) | 204/204 focused Node tests and all 14 actual native filesystem/lifecycle cases pass |
| Independent artifact verification | ZIP matches GitHub SHA-256; receipt and simulator selection match the exact commit and attempt |
| Independent reconstruction | All 28 harness inputs match; both harness outputs and the synthetic payload reproduce exactly; all 23 application inputs match and the seven rebuilt asset hashes reproduce the native receipt's web-manifest hash |
| Remaining warnings | Seven existing lint warnings and the existing web chunk-size warning |

The native cases cover startup, foreground and relaunch cleanup, completed/canceled/failed sharing, partial writes, stat failures, aborts, cleanup failure and retry, interrupted writes, and preservation of unrelated files and saved copies. The fixture contains 1,005 billing counters, push registrations and push deliveries each. Share callbacks are simulated; the filesystem plugin and application lifecycle are real simulator execution. The final receipt completed at **9:45 p.m. Central** (`2026-12-13T03:45:05.617Z`).

## Earlier attempt

Attempt 1 timed out in `xcrun simctl list --json` after 120 seconds, before simulator selection and before `xcodebuild` compilation. It executed zero native cases. Attempt 2 used the same source and workflow and passed on a fresh disposable simulator. The first attempt's infrastructure failure is retained; its underlying cause is not established, and it is not counted as an app pass.

## Evidence and boundaries

The [qualification record](evidence/A17-V5-NATIVE-QUALIFICATION-2026-12-12.json) contains run/job IDs, log and artifact hashes, the earlier failure, source bindings and independent reproduction results. The [unaltered native receipt](evidence/A17-V5-NATIVE-CACHE-RECEIPT-2026-12-12.json) records all 14 cases. Artifact `16655250093` has SHA-256 `db15e8298e037a4584d0251445485a7ffd7f315d6d620786ac94db3093fc2d53`; receipt SHA-256 is `9c243c340117ab865c04cb1ff80020c378bb9c4edfba27bfa4393e08ed06f970`.

No simulator executable was downloaded; native execution is supported by CI logs and the receipt. Independent reconstruction checks the source, payload and asset bindings, rather than claiming a second native execution. No new workflow, hosted sign-in, migration, signed build, Apple upload, purchase or production change was performed to complete this evidence review.

## Signed package and owner-only delivery

The single signed v5 package is **0.3.1 (308)**, produced from exact candidate `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66`. Independent review matched all 23 source inputs and seven packaged web files. The delivery worker repeated native package verification and uploaded the same IPA once. Apple confirmed `VALID`, `INTERNAL_ONLY` and `IN_BETA_TESTING` for the unchanged one-person owner group at 10:38 p.m. Central. The [delivery record](../../docs/staging-build308-owner-delivery.md) retains the original signed, independent, preflight, accepted-upload and final-delivery receipts.

The owner completed the bounded Build 308 export/cache sequence. All three account exports matched, English/Spanish cancellation and account resets passed as owner-reported observations, the controlled cache report matched the signed build, and the final independent server check found unchanged data and zero sessions. The [device record](A17-V5-BUILD308-DEVICE-QUALIFICATION.md) preserves evidence boundaries. Build 305's prior v4 evidence remains historical.

The other 89 relation dispositions, six non-relational scopes, 15 retention decisions, A-03 expiration attribution, genuine StoreKit purchase/restore/lifecycle testing, recovery proof and product/rights/privacy decisions remain open. This milestone does not establish full A-17 or release readiness.
