# A-17 physical cache observation — verification

December 12, 2026 · America/Chicago

Candidate `ac7e1f5c416e9909aca063e5e93d0da455bbc7fd` on `codex/a17-device-cache-check` adds a staging-only native observation screen for foreground and relaunch cleanup. Build 299's six owner-reported functional passes and five independently matched saved files remain recorded at `90155f6a7341903494088950f4ad895186850d8c`.

The diagnostic plants and independently reads two synthetic export-shaped files while signed out. Separate Cache and Documents controls must survive. Resume requires an inactive-to-active event in the same WebView; relaunch requires a different WebView and the stored preparation record. The observer never invokes the cleanup function being measured. Interrupted preparation and invalid lifecycle sequences fail closed. The report contains no account data, credentials or filesystem paths.

## Verification scope

- 156 distinct Node checks: 105 existing native/export checks, 48 controller/adapter/report checks and three English/Spanish UI checks.
- Five Python packaging checks and TypeScript verification.
- Changed-source lint: zero errors and warnings. Repository-wide lint: zero errors and seven existing warnings.
- Independent offline web build: seven assets and 21 reviewed input hashes verified at this exact candidate. No hosted requests were made.
- GitHub run [49036707657](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49036707657), attempt 1, passed the same 156 Node checks, five Python checks, TypeScript, unsigned iOS compilation and all 14 native filesystem/lifecycle cases at the exact candidate. CI repetitions are not added to the distinct test count.
- The downloaded archive digest, complete success receipt, all 24 harness input hashes, three signed-cleanup identities, four qualified collector identities and the independent web manifest were verified. All seven locally built web assets match their manifest hashes.

The delivery cleanup source, startup/resume entry and dependency lockfile remain byte-identical to signed Build 296. All four export collector files remain byte-identical to qualified Run 19. The simulator uses the real Capacitor filesystem and application lifecycle, with simulated Share callbacks and synthetic remote data. Its results do not establish physical-device execution of the new observation screen.

The earlier candidate `f3291f4` also completed these 14 native cases, but was superseded by the lifecycle-timing correction in `2ef6d43`. Both attempts of run 49032116389 at that corrected source passed the code, packaging and compilation checks, then timed out at the first candidate launch before completing any native case. Both failed receipts and selected log lines remain under `tests/subscriptions/evidence/A17-PHYSICAL-CACHE-ATTEMPT1-*` and `A17-PHYSICAL-CACHE-ATTEMPT2-*`. Later success does not replace those failures.

## Previous simulator blocker

At 4:33 p.m. Central, run [49034256651](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49034256651) at `e1a9a573a8ee0196e5c310e502b2cf49f099b37c` confirmed the simulator could not launch `com.apple.Preferences` (Apple Settings): `ETIMEDOUT`, 121,464 ms elapsed against the unchanged 120,000 ms limit, empty stdout/stderr. This occurred before candidate installation and before any export fixture was created. The 156 Node checks, five Python checks, TypeScript and unsigned compilation passed, with zero completed native cleanup cases. This isolates that run's blocker to simulator/system-app launch; it does not establish the underlying host/service cause.

The completed job log and published artifact metadata are recorded in `evidence/A17-PHYSICAL-CACHE-SYSTEM-LAUNCH-BLOCKER-2026-12-12.json`. GitHub reports artifact 16642239403 with SHA-256 `24d14e62e4f49acc347313f84200dc20656325d9d8b3c3345dbf37ac3317c79e`. After the execution environment recovered, the archive digest, complete failed receipt and all 24 harness input hashes were independently verified. The raw failure receipt is retained as `evidence/A17-PHYSICAL-CACHE-SYSTEM-LAUNCH-FAILED-2026-12-12.json`. The independently built web manifest at this source was already verified locally, with seven assets and 21 input hashes (SHA-256 `3254b11df6f6097172c7cc3ce517e5ea04c7c75b96df676deba95c550c042376`).

## Fresh simulator verification

At **5:00 p.m. Central**, run 49036707657 completed successfully at `ac7e1f5c416e9909aca063e5e93d0da455bbc7fd`. It created a new disposable iPhone SE (3rd generation) simulator on the same iOS 26.2 runtime, using Xcode 16.4. Its identifier differs from the preconfigured template and matches the native-test step's `DEVICE` value in the job log. Settings launched and terminated successfully before the candidate was installed. All 14 cleanup cases then passed without changing operation timeouts or cleanup criteria.

This run demonstrates that a fresh simulator completed the verification. It does not prove why the earlier simulator launches timed out. No app source changed between the system-app probe and the fresh-device investigation; only simulator provisioning and candidate documentation changed.

| Evidence | Verified value |
| --- | --- |
| GitHub job | `150833173369` |
| Artifact | `16643771504`, 13,181 bytes |
| Archive SHA-256 | `0f1b128c6c091423070489c7634e4cdf821901b52efdb742a34ee1bf84c59454` |
| Raw success receipt SHA-256 | `0669559f3cb898d2b6b9f8aaed1d59f12e4e66f63f70e427189d95d56f951c1b` |
| Selection receipt SHA-256 | `9b9431c82f4ba8ac91beb3f381177063fcc0d41ab16b051e7739022e5a45bd29` |
| Independent web-manifest SHA-256 | `3f446b61a2b07d90599b48b05ed81f6a8fc02b43abb7c016b81a1600a3a300c9` |
| Harness manifest SHA-256 | `944645530a3f02fa78351b6df21d135cb23441caef2e51b595d373c2c54fac92` |
| Synthetic export payload SHA-256 | `0a100908ea0459588e23a91cf78f6cb4591bc042ec1b5da69cd745c1f88e2d28` |

The raw receipt, selection receipt, independent verification summary and selected job-log lines are retained under `evidence/A17-PHYSICAL-CACHE-FRESH-SIMULATOR-*`. The payload covered 50 categories, 1,005 push registrations and 1,005 deliveries. The intentional cleanup-failure case correctly retained one temporary source until its retry removed it; the receipt records both outcomes. Unrelated files, the nested directory and saved copies survived. Hosted sessions started: zero. Apple uploads: zero. Physical-device verification, full A-17 and release readiness remain false.

## Signed staging Build 305 verified

The owner explicitly approved **one signed staging build at `ac7e1f5`**. The approved `solapath-ios-staging-export` workflow completed as version **0.3.1, Build 305** in **2 minutes 11 seconds**, beginning at 5:39 p.m. Central on December 12, 2026. This single-build approval is consumed. No second signing run was submitted.

The prepared configuration is pinned to the exact candidate. Its active staging publishable key and three existing synthetic actor IDs match verified signed Build 296. A read-only staging check confirmed the three actors still exist. The independent web build using this actual public configuration passed all 21 reviewed input comparisons and seven asset hashes, with manifest SHA-256 `240b51fd1007d784a3499c2d9da2d1c30fe71a4b4f4ff1c684d237da850e88ce`. This is separate from the simulator's synthetic-key manifest. Public configuration SHA-256: `197aa3515415a107f0cecda6f6dcd22620abd973591965092f4b1b02d6d82a73`.

The earlier direct app URL displayed a blank page. On continuation, the main Codemagic page and its **Return to app** link opened the signed-in Applications dashboard. The exact branch and reviewed commit were selected there. The retained preparation record describes the earlier blocked state; it is superseded by this completed run.

- [Successful signed build](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1ddb2cdbc5e1154479747c).
- CI: 89 selected Node checks, Python sets of 11 and five checks, TypeScript, and lint passed. Lint retained seven existing warnings and zero errors. These repeat relevant checks; they are not added to the earlier distinct test totals.
- CI verified the Apple signing chain, signer/profile match, entitlement limits, source/resource hashes, staging identity, internal-only local export and build-number freshness.
- Downloaded IPA: **7,910,921 bytes**, SHA-256 `969b7474c8f27e14b8e866a584e43e6ed5260a4eb636e8d67d3df4214a8a7a14`, matching the CI receipt exactly.
- Raw receipt SHA-256: `283135573573856ee488168f86d850479cdd40d3a897161d23dcd991503a62e2`. Downloaded receipt ZIP SHA-256: `57dff856570e2d052e219164c685cbc34e5982b722a7b893b4dff5e4e076e690`.
- Independent local inspection matched all seven packaged web files to the separate build and verified all 21 reviewed source input hashes, native configuration, permitted capabilities, privacy declarations, staging identity and distribution-profile identity/validity. OpenSSL verified the profile's CMS content signature. Apple signature trust was verified in the Mac CI run and was not repeated on the Linux host.

The raw receipt, independent inspection and completion record are retained under `evidence/A17-PHYSICAL-CACHE-BUILD305-*`. That signing workflow stored its artifacts only and performed no Apple upload or TestFlight assignment. The subsequent approved delivery and physical observations are recorded below.

## Owner-only delivery and returned iPhone observations

The separately approved encrypted transfer and one owner-only TestFlight delivery completed at 6:32 p.m. Central on December 12, 2026. Apple build `7c6d5a32-cf27-418b-a1da-1834a43e766a` is valid, internal-only and available to the existing one-person owner group, with automatic distribution off and zero individual testers. One upload and one assignment occurred; no additional app was signed. [Delivery receipts and temporary-control cleanup](https://github.com/rodriguezdiego326-max/the-way-app/commit/1b03813aff82246778b6ae254827a4292abe8af3) retain those results.

The owner confirmed **305 installed**, **Test 1 pass**, and **Test 2 pass**, then returned `solapath-cache-check-report-60c7223c67c6c4a6b62c0d98c96778d4.json`. The unchanged 1,224-byte file has SHA-256 `47a2521021522bd9556c64eeb1ed5982013e84d705f397b65c5c1f28420d74f9`. It passed the reviewed file checker with the network guard enabled at exact source `ac7e1f5c416e9909aca063e5e93d0da455bbc7fd` and build 305. Canonical bytes, exact schema, ordered observations, source/build identity, timestamp order and freshness, file counts and both controls passed. Negative checks rejected the wrong source, wrong build, a remaining export file and a lost Documents control.

| Observation | Reported time, Central | Files before → after | Lifecycle | Controls |
| --- | --- | --- | --- | --- |
| Resume | December 12, 6:47:55 p.m. | 2 → 0 | Same WebView; background transition observed | Cache and Documents preserved |
| Relaunch | December 12, 6:49:17 p.m. | 2 → 0 | Different WebView | Cache and Documents preserved |

The report was saved at 6:50:31 p.m. Central. Its source, bundle, version and build match the independently verified signed IPA and final Apple delivery receipt. The retained IPA bytes and both reference receipt hashes were rechecked, and the five diagnostic/verifier source files match the signed source. Both observations follow the verified delivery. The observer does not invoke the cleanup routine being measured.

These are controlled synthetic-file observations correlated with the owner's physical-iPhone actions and the verified delivered build. The report is not cryptographic hardware attestation and does not establish the exclusive cause of every deletion. The returned file, validator receipt and correlation record are under `evidence/BUILD305-PHYSICAL-CACHE-2026-12-12`. No hosted request, app change, new build or Apple upload was needed to validate them.

## Physical-cache milestone completed

The owner confirmed **“Finished — signed out”** after the saved report was validated. The instructed Finish check reset and final signed-out screen are now recorded as owner-reported. No separate native filesystem read was made after that reset. The original report and validation/correlation receipts remain unchanged; `evidence/BUILD305-PHYSICAL-CACHE-2026-12-12/completion.json` closes the formerly pending completion step.

Both controlled resume and relaunch observations, signed-build correlation and owner completion are accepted within the scope above. The physical-cache milestone is complete, and no additional iPhone action is needed for it. This does not approve a retention schedule or establish provider/backup disposal. Full A-17 and release readiness remain open.

The next bounded review is to refresh the broader export/retention audit for the implemented 50-category v4 collector and this completed cache evidence. The existing 48-category v3 catalog ledger remains historical evidence; it must not be relabeled as a current v4 audit. A-03 expiration attribution and Apple purchase readiness remain separate requirements.
