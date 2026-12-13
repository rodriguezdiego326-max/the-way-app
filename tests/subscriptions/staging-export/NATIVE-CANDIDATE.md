# Export-only iOS candidate

The V2 export client has a separate native packaging path on `codex/a17-billing-export-v5`, pinned to `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66`. The ordinary production and recovery builders remain separate. No account passwords or live fixture bindings belong in this repository. See the [completed v5 native verification](../A17-V5-NATIVE-QUALIFICATION.md).

## What is built

The isolated web entry in `src/stagingExport` selects the 62-category, 488-field v5 collector. Its five collection/projection modules must match genuinely qualified Run 113 source `02fe3179256d5b431a48a383039aab3326dc910b`. File delivery and app lifecycle must match signed Build 296 source `52037ad4b5586e74b3685237d557dadb653f14df`; package.json and the lockfile match the separately qualified Run 113 toolchain. Every other bundled input must match the exact reviewed build commit. The ordinary application keeps its default collector.

The device transport permits argument-free POSTs to `export_my_push_records_v1` and `export_my_billing_records_v1`. It requires prior server Auth verification and a matching response actor, and rejects arguments, alternate schemas, direct raw-table access, expired sessions and malformed envelopes. The qualified collectors check every projected field and fail the entire export on a mismatch.

Capacitor regenerates the native package using only App, Filesystem, Share and SplashScreen. The staging identity is `com.rfgforge.solapath.staging`, display name `SOLAPATH Staging`, version `0.3.1`. Preparation removes production URL handlers, push entitlements, background audio and microphone declarations, and adds the file timestamp privacy declaration needed by Filesystem. It runs in a disposable checkout because native source files are retargeted there.

## Offline verification

The branch-specific native-cache workflow prepares synthetic configuration, compiles an unsigned Release simulator app, checks packaged resources, and runs 14 real native filesystem/lifecycle cases. The export fixture is produced through the real SDK, device transport and qualified collector against a local synthetic provider. It has 62 categories, including 1,005 billing counters, 1,005 push registrations and 1,005 deliveries. The independent host checks every temporary and saved file byte against that fixture.

The workflow has read-only repository permissions and uses no account credentials. Share completion, cancellation and errors are simulated callbacks; Filesystem is the real Capacitor iOS plugin. The actual application entry performs startup, foreground and relaunch cleanup. The receipt cannot prove UIKit gestures, hosted Auth from the native WebView, or physical-iPhone qualification. Build number 286 in this workflow is synthetic and reserves no Apple build number.

Local checks:

```sh
NODE_OPTIONS="--import=$PWD/tests/subscriptions/offline-network-guard.mjs" node --test scripts/test-staging-export-ios.mjs tests/subscriptions/staging-export-device.test.mjs tests/subscriptions/staging-export-billing-device.test.mjs scripts/test-staging-billing-export-file.mjs tests/subscriptions/data-export*.test.mjs
python3 scripts/test-staging-export-ios.py
python3 scripts/test-staging-ios.py
npm run typecheck
npm run lint
```

## Signed candidate

The manual Codemagic workflow `solapath-ios-staging-export` requires an exact reviewed commit and a base64-encoded JSON object containing only `publishableKey`, `actorIds` (A/B/C), and the matching `sourceCommit`. Base64 is encoding, not encryption; never include passwords, tokens, or privileged keys. Supply the reviewed synthetic binding privately at build time. The existing staging signing group supplies the separate Apple app record ID.

The builder checks the public key at the pinned V2 Auth settings endpoint, including an invalid-key rejection control. It does not sign in or run another hosted qualification. Apple inventory must resolve the separate staging record; the new build number is at least 286, above the current Apple inventory, and at least the CI counter. Unknown inventory fails closed.

The workflow produces a local internal-testing-only IPA and a sanitized verification receipt. It verifies bundle identity, source and resource hashes, signing certificate, provisioning profile, allowed entitlements, and build-number freshness. It contains no upload or TestFlight distribution step. Starting signing and distributing a candidate are separate actions. Retain private run evidence outside this public repository.

The project comparison parses the OpenStep project with Capacitor's existing locked dependency. It ignores serialization order, comments, and the specific signing settings and target attributes written by `use-profiles`. All other project fields and string values remain checked. Actual signing identity is checked against the exported IPA and embedded provisioning profile. Verification failures report only a fixed stage label, never assertion values or configuration contents.

## Device gate

After an approved signed candidate is uploaded and assigned to the owner group, confirm the installed staging build, use the three existing synthetic accounts, and test EN/ES export, JSON completeness, account isolation, share completion/cancellation, retry, sign-out, and cache cleanup after foreground/relaunch. Actual results are required before marking A-17 device-qualified. The session-expiration and Apple purchase gates retain their own evidence and remain independent of this candidate.

For each returned v5 JSON file, use `scripts/check-staging-billing-export-file.mjs <export.json> <private-expected.json>`. Generate the private expectation with `billingExpectation(packet, actorLabel)` and the independently reviewed retained fixture packet. The checker verifies the current collector identity, exact canonical JSON, all 62 categories and projected values, and export freshness. Its sanitized receipt reports only the actor label, category count and total rows. A matching file does not establish that it came from an iPhone or that a hosted session ran; retain separate device observations and server evidence. The checker performs no network requests.
