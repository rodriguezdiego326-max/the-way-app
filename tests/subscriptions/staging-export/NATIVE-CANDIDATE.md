# Export-only iOS candidate

The V2 export client has a separate native packaging path on `codex/staging-export-native-v3`. The ordinary production and recovery builders remain separate. No account passwords or live fixture bindings belong in this repository.

## What is built

The isolated web entry in `src/stagingExport` uses the existing 48-category collector. Every web source input and the dependency lockfile must match `ee55b191e2f3049e67ec92c21adcedd8926a35a5`. A changed export source fails preparation and requires new review and qualification.

Capacitor regenerates the native package using only App, Filesystem, Share and SplashScreen. The staging identity is `com.rfgforge.solapath.staging`, display name `SOLAPATH Staging`, version `0.3.1`. Preparation removes production URL handlers, push entitlements, background audio and microphone declarations, and adds the file timestamp privacy declaration needed by Filesystem. It runs in a disposable checkout because native source files are retargeted there.

## Offline verification

The branch-specific GitHub workflow prepares synthetic configuration, compiles an unsigned Release simulator app, checks the packaged resources, installs it, and verifies an eight-second launch. It has read-only repository permissions and uses no account credentials. The resulting screenshot and receipt do not prove real sign-in, successful sharing, or physical-device qualification. Build number 286 in that workflow is synthetic and reserves no Apple build number.

Local checks:

```sh
node --test scripts/test-staging-export-ios.mjs tests/subscriptions/staging-export-device.test.mjs tests/subscriptions/data-export*.test.mjs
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
