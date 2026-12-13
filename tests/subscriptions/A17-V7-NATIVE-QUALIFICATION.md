# V7 staging integration and native qualification complete

The former-household invitation export is integrated into the isolated staging app and has passed native simulator qualification. Candidate **`8a850ce83c7bde010fb92a16fc297e8fda48d100`** remains pinned on `codex/a17-former-household-export-v7`; its tree is `463e60f176026c7c608027a9911ee4325f9c2325`. Evidence is recorded separately on `codex/a17-v7-native-evidence`.

The staging screen now uses the hosted-qualified v7 collector and explains the additional own-action scope in English and Spanish. The device transport permits only the new zero-argument public export RPC and checks its account, current membership scope, envelope and counts. The unchanged collector validates the three restricted fields and completes the **69-category / 520-field** file. The ordinary production entry is unchanged.

## Verification

| Check | Result |
| --- | --- |
| [Release Run 13](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49099226345) | 1,012/1,012 tests, zero failures/cancellations/skips; dependency audit, typecheck, lint, language, 134 Scripture assets and web build pass |
| [Native Run 13, attempt 1](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49099226360) | 325/325 focused Node checks, five Python guards, unsigned iOS compilation and 14/14 native filesystem/lifecycle cases pass |
| Independent reconstruction | All 34 harness inputs, both harness assets, the complete synthetic payload, all 25 application inputs and seven application assets match |
| Retained source | Seven export modules plus six delivery/lifecycle/UI/toolchain inputs remain byte-identical to hosted-qualified source `6a09c2dd9becdd1d77fd4ce2f2f25e2e2b89f54d` |

The test counts overlap and must not be added. The native receipt completed at **4:47:21 a.m. Central on December 13, 2026**. The workflow used Xcode 16.4 (16F6) and a fresh disposable iPhone SE (3rd generation) simulator with the recorded iOS 26.2 runtime. Startup took several minutes; this attempt completed successfully without retry or weakened checks.

The native tests use the real Capacitor filesystem plugin and application lifecycle, with simulated Share callbacks. They verify startup, foreground resume, relaunch, successful delivery, cancellation, Share failure, partial-write and stat failures, abort during sharing, an active cleanup sweep, cleanup failure and retry, recovery of an interrupted write, and preservation of unrelated/nested files and saved user copies. Each of the five large payload categories contains 1,005 records, including the new invitation history, and full payload bytes are checked.

The [exact downloaded receipt](evidence/A17-V7-NATIVE-RUN13-RECEIPT-2026-12-13.json) and [machine-readable review](evidence/A17-V7-NATIVE-QUALIFICATION-2026-12-13.json) retain source, logs, artifact identities, simulator selection, source/asset hashes and scope flags.

- Downloaded ZIP: **26,942 bytes**, SHA-256 `618d0deda6c91dc70dab89598a8a2b54b004fcf244c39438ebcb5c47edcc68ec`.
- Native receipt: **3,797 bytes**, SHA-256 `090800398554509c138a3960eebecb2492967c56250a362b937a9a2cf082dff8`.
- Harness manifest: `25c0f90964bdfd2322ffb31cd578aff25116bc620f437bf8f9245090f81abd70`.
- Reconstructed application manifest: `91f927dc901a73be8c616b746468e9e6ea5df339b6a662c33623fab245434015`.
- Complete synthetic export payload: `d5c014449c005e8bc30aab53d09f30e1487e57f796ce8d93aa897fb9ea292945`.

The native executable was not independently downloaded; execution is supported by the CI logs and source-bound receipt. The independent review rebuilt and matched the web inputs, assets and complete payload. Seven existing lint warnings, existing web import/chunk warnings and legacy GitHub action-runtime notices remain.

## Signed staging build handoff

Use the unchanged candidate branch and exact commit above with the prepared manual `solapath-ios-staging-export` workflow. Bind its reviewed commit and staging-only public-key/synthetic-actor configuration to that source. Allocate an unused build number through the existing guarded allocator, then independently verify the resulting IPA's signing, bundle, provisioning, source inputs and packaged web assets before owner-only TestFlight delivery. Do not infer a new build number from Build 310 or from the offline simulator's synthetic build identity.

Build **310 remains the installed and phone-qualified v6 baseline**. No v7 signed package, Apple upload, real Share-sheet result or physical-device cache check is claimed here. A new signed v7 build and bounded owner-device sequence are next. The exact v7 file verifier is ready for the retained A/B/C fixtures: complete row totals **6,100 / 71 / 74**, restricted invitation rows **1,011 / 3 / 5**.

No hosted sign-in, database mutation, retention change, production deployment or purchase occurred in this integration/native milestone. The final hosted inventory remains the earlier **4:15:53 a.m. Central** observation; it was not repeated or relabeled as current. The other 69 subject-response candidates, four contributor cases, six store/provider scopes and 15 retention decisions remain open. Full A-17 and release readiness remain false.
