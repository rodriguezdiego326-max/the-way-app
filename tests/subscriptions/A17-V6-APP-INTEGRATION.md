# V6 staging app integration and native qualification

The isolated staging export screen now uses the hosted-qualified v6 collector. It exports **68 categories / 517 allowed fields**, including the requester's community records and current-household participation. English and Spanish screens describe that scope. Production entry points and the installed Build 308 remain on their prior implementation.

The six collector/sanitizer modules are byte-bound to hosted Run 114 source `4757fea46d148690483f87f1140170baf5b14774`. File delivery and application cleanup remain byte-identical to the previously signed baseline `52037ad4b5586e74b3685237d557dadb653f14df`; dependency files also remain unchanged. This preserves historical evidence without relabeling it as v6 phone evidence.

The staging transport permits only the zero-argument public community RPC after server Auth verification. It checks actor, exact envelope/category counts, row bounds and current learned household before the unchanged collector validates every allowed field and rechecks account/household authority. Raw private relations, alternate-account parameters, writes and token refresh remain blocked. Invalid responses discard the complete export.

## Verification completed

- The actual SDK, staging transport and actual collector run together offline for all three synthetic accounts, including a shared adult. Failure cases cover wrong account, revoked household, private invitation fields, malformed envelopes, oversized responses, expiry, abort and provider errors.
- English and Spanish privacy-screen tests verify v6 delivery, reject invitation codes without offering a partial file, and clear prepared exports on account switching.
- The new strict file checker compares canonical JSON against independently declared v6 expectations, including all fields and all 68 categories. It does not by itself establish Auth or phone provenance.
- The native harness produces the actual synthetic v6 payload with 1,005 circles, billing records, push registrations and deliveries. The unsigned simulator runs the existing 14 filesystem/lifecycle cases using the real Capacitor filesystem plugin; share callbacks remain simulated.
- The branch-only native workflow has no secrets, hosted sign-in, signing or Apple upload. The offline release workflow includes all community SQL/collector/hosted-runner tests and the new device/file checks. Native source preparation rejects drift from the qualified modules.

Native and full offline CI now pass at exact candidate `255215cf770d0d21333559c685870fa0330ba5c8`: **795/795 release tests, 261/261 focused Node tests, 5/5 Python checks and 14/14 native cases**. Counts overlap. The [completed qualification](A17-V6-NATIVE-QUALIFICATION.md) records the artifact comparison and retained first-attempt simulator failure. Physical-device qualification remains pending.

## Signed-build handoff

With native verification complete, use the existing manual `solapath-ios-staging-export` workflow on this branch with the exact reviewed integration commit. It requires the existing isolated staging configuration, allocates an unused Apple build number, signs only `com.rfgforge.solapath.staging`, and emits a verified IPA and receipt. It has no publishing step. A package review must bind the signed artifact to that exact source and staged web assets before owner-only distribution.

No new build number is claimed here. Build 308 remains the installed v5 app. V6 signing, Apple delivery and bounded phone qualification are separate remaining steps. Full A-17 remains open for the other 69 subject-response candidates, former-household history, four contributor cases, six stores/provider scopes and 15 retention decisions. This change does not introduce a retention job or change hosted data.
