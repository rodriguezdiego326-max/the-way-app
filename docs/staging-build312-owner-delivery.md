# Build 312 v7 owner-only TestFlight delivery

December 13, 2026 · Central time · Completed at 5:14:18 am Central on December 13, 2026

**SOLAPATH Staging 0.3.1 (312) is available to the existing one-person owner TestFlight group.** Apple reports `VALID`, `INTERNAL_ONLY` and `IN_BETA_TESTING`. Physical-device qualification is pending. Build 310 remains the last owner-confirmed installed and phone-qualified v6 baseline.

## Signed package and independent review

The [single signing run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e7ab2dbc5e1154479a5e5) completed in **6 minutes**, from exact candidate `8a850ce83c7bde010fb92a16fc297e8fda48d100` on `codex/a17-former-household-export-v7`. The allocator selected unused build **312**. That runnable branch remains pinned and unchanged.

The **7,914,651-byte** IPA matches SHA-256 `8e2b61817b39230a9155e5065d05a660a3fd4b1415234a94c9ad7b13204ef423`. Independent reconstruction matched all **25 source inputs and seven packaged web assets**, staging configuration, build identity and distribution-profile identity. The package exports v7's **69 categories / 520 allowed fields**, including only the requester's own retained invitation actions outside the current household. This is not a reconstruction of all former household membership or erased invitation history.

All seven export modules retain hosted-qualified source `6a09c2dd9becdd1d77fd4ce2f2f25e2e2b89f54d`. Delivery/lifecycle cleanup retains source `52037ad4b5586e74b3685237d557dadb653f14df`. The [native qualification](https://github.com/rodriguezdiego326-max/the-way-app/blob/7fdda30b76b0dbc35561727a7f31d570dbeddb20/tests/subscriptions/A17-V7-NATIVE-QUALIFICATION.md) already records Release Run 13, Native Run 13 and their independent review. The signing workflow additionally passed **319 focused tests**, typecheck and lint with seven existing warnings. These overlapping test counts are not added.

The signing worker used **Xcode 27.2 (27B52)** and verified native compilation, strict Apple code signature, signing-certificate/profile match, entitlements, package resources and build-number freshness. The independent local review repeated source, asset, configuration, identity and profile checks and verified the embedded profile's CMS signature without establishing Apple chain trust. It did not repeat macOS `codesign`. The delivery worker repeated native code-signature, profile, entitlement and resource checks before uploading the same IPA.

The [exact signing receipt](../tests/subscriptions/evidence/A17-V7-SIGNED-BUILD312-RECEIPT-2026-12-13.json) and [independent comparison](../tests/subscriptions/evidence/A17-V7-SIGNED-BUILD312-INDEPENDENT-2026-12-13.json) are retained. Receipt SHA-256: `95032cd70dd2287bf48bbc3585d03bd62d817ab9616ab16135035fa3c8a53607`. Downloaded receipt archive SHA-256: `c81ee110374fefc7ab4fe0934e8a2a2a5a2f95502d85fffc5dff3e93c3ed34d9`. Reconstructed web manifest: `e62a5f46ff4ad836f46585e123920c1be2e8001bec18143a874c59d330d9fa86`.

## Owner-only delivery

The [single delivery run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e7d0cdbc5e1154479a6c5) used reviewed control commit `1372a9f8d72ccdfdd3feb064f699717a009841db`, tree `f81cd8da327acf61b87fd19cfd1a5c77d7c804bd`. The complete remote tree was independently matched before submission. All **25 delivery guard tests** passed locally and on the worker; these are the same tests, not 50 independent checks. Authenticated transfer recovery also matched the actual signed IPA locally.

| Check | Verified result |
| --- | --- |
| Apple app | SOLAPATH Staging, `6845691284`, `com.rfgforge.solapath.staging` |
| Version/build | 0.3.1 (312), Apple build `6554ea0b-0438-4741-852c-f3038e65fc3f` |
| Processing/access | `VALID`, `INTERNAL_ONLY`, `IN_BETA_TESTING` |
| Audience | Existing SOLAPATH Staging - Owner group; exactly one retained tester; zero individual testers |
| Distribution | Automatic distribution disabled; public link disabled; prior group assignments preserved |
| Operations | One accepted upload and one owner-group assignment; no rebuild or resign |
| Completion | 5:14:18 am Central on December 13, 2026 (`2026-12-13T11:14:18.503Z`) |

Independent receipt review verified schema, source/control identity, signed-package hash, group/tester binding, Apple states, operation counts and chronological timestamps. Delivery archive SHA-256: `1cf2b03c398d19e50d4d4d37a7b1459e6ff06a349395fb1d9ff9c4883a9454c7`. Final delivery receipt SHA-256: `c2adaf6eec62ea3a3968afe0308e2de3650eb2374d4c261ab642d6af1e5505d6`. The [preflight](../tests/subscriptions/evidence/A17-V7-BUILD312-PREFLIGHT-2026-12-13.json), [accepted upload](../tests/subscriptions/evidence/A17-V7-BUILD312-UPLOAD-PROGRESS-2026-12-13.json), [final delivery](../tests/subscriptions/evidence/A17-V7-BUILD312-DELIVERY-2026-12-13.json) and [independent review](../tests/subscriptions/evidence/A17-V7-BUILD312-DELIVERY-REVIEW-2026-12-13.json) contain sanitized evidence only.

## Closure and phone handoff

The established encrypted transfer used the existing public repository. The one-use key was kept outside Git and supplied to the Codemagic delivery input. Neither plaintext IPA nor key was committed. Temporary delivery workflows, helpers and encrypted transfer are removed from this branch tip; `codemagic.yaml` is restored byte-for-byte to the candidate. The encrypted transfer remains in Git history. The local one-use key copy is deleted after receipt verification; this does not claim deletion of Codemagic's submitted input record.

The [bounded phone sequence](../tests/subscriptions/A17-V7-BUILD312-DEVICE-HANDOFF.md) is next. Independently prepared expected totals are **A 6,100; B 71; C 74** across 69 categories, including **1,011 / 3 / 5** restricted invitation records. Those are expected values, not completed device results.

This milestone made no synthetic-account sign-in, database/retention change, production deployment or public App Store release. The last hosted inventory remains the earlier **4:15:53 a.m. Central** observation, not a fresh server check. The other 69 subject-response candidates, four contributor cases, six store/provider scopes and 15 retention decisions remain open, alongside A-03 attribution, genuine StoreKit purchase/restore/lifecycle qualification, recovery proof and product/rights/privacy decisions. Full A-17 and release readiness remain false.
