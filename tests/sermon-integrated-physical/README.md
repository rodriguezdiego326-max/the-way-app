# Integrated generated physical fixture: preliminary evidence contract

No hardware harness, archive, device test, or distribution is provided by this directory yet. The pure receipt verifier is a narrowly scoped prerequisite for the separate future fixture in tests/subscriptions/A17-INTEGRATED-PHYSICAL-PROTECTION-QUALIFICATION-PLAN.md. It performs no I/O of its own and makes no changes to existing signing workflows. Do not use the structural verifier as a signer or infer hardware authenticity from it.

Run locally from the repository root:

```sh
node --test tests/sermon-integrated-physical/receipt.test.mjs
```

The expected package binding must be obtained independently from the reviewed signed-package and exact-source manifest (including the actual build number and bundle ID, signed IPA digest, cache and generated-module manifest, fixture digest, and 18 ordered case names). A reported device receipt is not an independent source for those expected values. The device cannot read its uploaded IPA digest: the input binding is validated separately and the device fields must match it. The verifier only checks the *shape and consistency* of specified claims, not signatures, provenance, real device events, or actual Apple inventory. A valid synthetic example returns STRUCTURE_VERIFIED_NOT_AUTHENTICATED, with signing and release both false. All proof booleans must later be populated from independent observed outcomes by the physical harness; no invented or substituted claims.

Before signing, the actual isolated iPhoneOS target must be implemented, have its source-specific safe storage and bridge reviewed, and compile unsigned. Strict protection/refusal and all prior native recovery tests remain unchanged. A new signing step requires explicit approval for one update to the existing owner-only fixture; Staging 341 and prior fixture data must remain untouched. Only generated samples, synthetic owner/account state and local-only sharing are permitted. A verified owner-device result bound to that package is required before calling the generated integrated hardware test passed. Even that result does not qualify normal navigation, real microphone, live cloud, public sharing, actual account deletion or release.
