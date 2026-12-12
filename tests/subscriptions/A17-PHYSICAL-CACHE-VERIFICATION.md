# A-17 physical cache observation — preflight verification

December 12, 2026 · America/Chicago

Candidate `e1a9a573a8ee0196e5c310e502b2cf49f099b37c` on `codex/a17-device-cache-check` adds a staging-only native observation screen for foreground and relaunch cleanup. Build 299's six owner-reported functional passes and five independently matched saved files remain recorded at `90155f6a7341903494088950f4ad895186850d8c`.

The diagnostic plants and independently reads two synthetic export-shaped files while signed out. Separate Cache and Documents controls must survive. Resume requires an inactive-to-active event in the same WebView; relaunch requires a different WebView and the stored preparation record. The observer never invokes the cleanup function being measured. Interrupted preparation and invalid lifecycle sequences fail closed. The report contains no account data, credentials or filesystem paths.

## Verification scope

- 156 distinct Node checks: 105 existing native/export checks, 48 controller/adapter/report checks and three English/Spanish UI checks.
- Five Python packaging checks and TypeScript verification.
- Changed-source lint: zero errors and warnings. Repository-wide lint: zero errors and seven existing warnings.
- Independent offline web build: seven assets and 21 reviewed input hashes verified at this exact candidate. No hosted requests were made.
- GitHub run [49034256651](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49034256651) compiles an unsigned iOS simulator app and checks 14 existing native filesystem/lifecycle cases. The preceding source `2ef6d43` passed the 156 Node checks, five Python checks, TypeScript and compilation on both attempts of run 49032116389, but both first app-launch commands timed out at 120 seconds before any native case. Both failure artifacts, all 24 harness input hashes and the independent web build were verified. The current candidate adds a Settings-app launch/termination preflight before installation or fixture creation, plus bounded simctl failure details. The diagnostic run failed at the independent system-app launch. All operation timeouts and the 14 cleanup criteria remain unchanged.

The delivery cleanup source, startup/resume entry and dependency lockfile remain byte-identical to signed Build 296. All four export collector files remain byte-identical to qualified Run 19. The simulator uses the real Capacitor filesystem and application lifecycle, with simulated Share callbacks and synthetic remote data. Its results do not establish physical-device execution of the new observation screen.

The earlier candidate `f3291f4` completed the same 14 native cases on the same Xcode/runtime combination. That supports a single unchanged retry, but does not establish the underlying cause of the launch timeout or qualify the corrected candidate. Both failed receipts and selected log lines are retained under `tests/subscriptions/evidence/A17-PHYSICAL-CACHE-ATTEMPT1-*` and `A17-PHYSICAL-CACHE-ATTEMPT2-*` and are not overwritten by a later pass.

## Current blocker

At 4:33 p.m. Central, run 49034256651 confirmed the simulator could not launch `com.apple.Preferences` (Apple Settings): `ETIMEDOUT`, 121,464 ms elapsed against the unchanged 120,000 ms limit, empty stdout/stderr. This occurred before the candidate-install step and before any export fixture was created. The 156 Node checks, five Python checks, TypeScript and unsigned compilation passed. The current candidate has **zero completed native cleanup cases** and is not device-qualified. This isolates the current run's blocker to simulator/system-app launch; it does not establish the underlying host/service cause or turn earlier failures into passes.

The completed job log and published artifact metadata are recorded in `evidence/A17-PHYSICAL-CACHE-SYSTEM-LAUNCH-BLOCKER-2026-12-12.json`. GitHub reports artifact 16642239403 with SHA-256 `24d14e62e4f49acc347313f84200dc20656325d9d8b3c3345dbf37ac3317c79e`. Artifact retrieval succeeded, but its binary contents have not been independently inspected: the execution environment disconnected and became offline. The independently built web manifest at this source was already verified locally, with seven assets and 21 input hashes (SHA-256 `3254b11df6f6097172c7cc3ce517e5ea04c7c75b96df676deba95c550c042376`).

## Next execution

Restore the work environment and complete the native simulator investigation/verification before declaring this candidate qualified. Keep the candidate pinned at `e1a9a573a8ee0196e5c310e502b2cf49f099b37c`. A subsequent signed staging IPA export uses the existing manual `solapath-ios-staging-export` workflow. The earlier one-build signing approval was consumed by Build 299. No additional signing run, Apple upload or owner-group assignment has occurred for this candidate. Automatic approval review also blocked opening Codemagic to prepare a new signing request because the Build 299 approval was already consumed; no alternate signing route was attempted.

After delivery and installation, leave Staging signed out. Select **Prepare resume check**, go to the Home Screen and return without closing. Select **Prepare restart check**, close Staging in the app switcher and reopen. Select **Save check report**, return the saved report, and select **Finish check**. Correlate the returned report with the verified signed build and the owner's iPhone observations; the report is not a cryptographic device attestation.

Physical cache qualification, full A-17 and release readiness remain open. A-03 expiration attribution, broader export coverage/retention and Apple purchase readiness are separate requirements.
