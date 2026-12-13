# Build 310 v6 owner-only TestFlight delivery

December 13, 2026 · Central time · Completed at 1:14:19 am Central on December 13, 2026

**SOLAPATH Staging 0.3.1 (310) is available to the existing one-person owner TestFlight group.** Apple reports `VALID`, `INTERNAL_ONLY` and `IN_BETA_TESTING`. Phone qualification is pending. Build 308 remains the last owner-reported installed build.

## Signed package and independent comparison

The [single signed build](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e421edbc5e11544799223) completed in **1 minute 55 seconds**, from exact candidate `255215cf770d0d21333559c685870fa0330ba5c8` on `codex/a17-community-export-v6`. It allocated unused Apple build number **310**. The runnable candidate remains unchanged.

The **7,913,765-byte** IPA matches SHA-256 `af62f14372fc62b89eeb27f2378f1504c0e9da04a3e4fd123631f4ebd7e4a8f6`. Independent comparison matched all **24 source inputs, seven packaged web files**, staging configuration, build identity and distribution-profile identity. The package contains v6's **68 categories / 517 allowed fields**. Its six collector/sanitizer modules retain hosted-qualified source `4757fea46d148690483f87f1140170baf5b14774`; delivery/lifecycle cleanup and package dependencies retain the prior qualified bindings.

The signing worker verified native compilation, strict Apple code signature, certificate/profile matching, entitlements, package resources and build-number freshness. The independent local review repeated source/resource/configuration/profile checks and verified the embedded profile's CMS signature without establishing Apple chain trust. It did not repeat macOS `codesign`. The delivery worker repeated native signature, profile, entitlement and resource verification before upload.

The [original signing receipt](../tests/subscriptions/evidence/A17-V6-SIGNED-BUILD310-RECEIPT-2026-12-13.json) and [independent comparison](../tests/subscriptions/evidence/A17-V6-SIGNED-BUILD310-INDEPENDENT-2026-12-13.json) are retained unchanged. Signing receipt SHA-256: `d71ebe2ce307faefb865ed516af45113a41fd15dd504503f53b97439ee6c30a6`; downloaded signing archive SHA-256: `b1d9a46c8e407dfb8479612f61f702546764bde606069462ca12955d4a72ec9c`.

## Verified owner-only delivery

The [single delivery run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e443ddbc5e115447992c7) used reviewed control commit `2bf4db84346a05652f6f7daf663edd01488f1e9c`. All **25 delivery safeguards passed locally and on the worker**. The same tests overlap and are not added together. The exact signed IPA was recovered from an authenticated encrypted transfer and reverified; delivery did not rebuild or resign it.

| Check | Verified result |
| --- | --- |
| Apple app | SOLAPATH Staging, `6845691284`, `com.rfgforge.solapath.staging` |
| Version and build | 0.3.1 (310), Apple build `79a76cd3-5374-4dae-9521-b47a73062fd7` |
| Processing and availability | `VALID`, `INTERNAL_ONLY`, `IN_BETA_TESTING` |
| Audience | Existing SOLAPATH Staging - Owner group; one retained tester; zero individual testers |
| Distribution | Automatic distribution disabled; no public link; prior group assignments preserved |
| Operations | One accepted Apple upload and one owner-group assignment; neither repeated |
| Completion | 1:14:19 am Central on December 13, 2026 (`2026-12-13T07:14:19.903Z`) |

A transient Apple read was retried, followed by read-only processing checks. Upload and assignment were not retried. Independent verification checked the exact receipt schema, source/control identity, package hash, group/tester identity binding, states, operation counts and chronological timestamps. Receipt archive SHA-256: `6873e8509340ff2cfcfb39d278f254bd482754f6e2272235624da8bf386b82f2`; final delivery receipt SHA-256: `c58978824f3684228552489e2cbfdb33256c744830dad8e72d771d9ae90acc7a`.

The [preflight](../tests/subscriptions/evidence/A17-V6-BUILD310-PREFLIGHT-2026-12-13.json), [accepted upload](../tests/subscriptions/evidence/A17-V6-BUILD310-UPLOAD-PROGRESS-2026-12-13.json), [final delivery](../tests/subscriptions/evidence/A17-V6-BUILD310-DELIVERY-2026-12-13.json) and [independent receipt review](../tests/subscriptions/evidence/A17-V6-BUILD310-DELIVERY-REVIEW-2026-12-13.json) are retained without raw user exports or credentials.

## Transfer closure and next milestone

Delivery reused the established encrypted transfer route through the existing public repository. The new one-use key was kept outside Git and supplied only to the Codemagic delivery input. Neither plaintext IPA nor key was committed. Temporary workflows, delivery helpers and encrypted transfer are removed from this branch tip; existing workflows are restored byte-for-byte to the qualified source. The encrypted transfer remains in Git history. Local one-use key copies are deleted after delivery verification.

The next milestone is the [bounded Build 310 phone sequence](../tests/subscriptions/A17-V6-BUILD310-DEVICE-HANDOFF.md): install the staging update, compare English A/B and Spanish C exports against independent expectations, check account-switch/share cancellation/retry behavior, verify resume/restart cleanup, finish signed out and obtain a fresh read-only server inventory. Expected hosted counts are **A 5,089; B 68; C 69**, across 68 categories. These are expected results, not completed phone tests.

This milestone made no synthetic-user sign-in, database/retention change, production deployment or public App Store release. The final hosted inventory retained from the previous milestone remains the **12:15 a.m. Central** observation; it is not relabeled as current. Full A-17 remains open for the other 69 subject-response candidates, former-household invitation history, four contributor cases, six store/provider scopes and 15 retention decisions. A-03 expiration attribution, genuine StoreKit purchase/restore/lifecycle qualification, recovery proof and product/rights/privacy decisions also remain open.
