# Build 308 owner-only TestFlight delivery

December 12, 2026 · Central time · Completed at 10:38 p.m.

**SOLAPATH Staging 0.3.1 (308) is available to the existing one-person owner group.** Apple reports `VALID`, `INTERNAL_ONLY` and `IN_BETA_TESTING`. The bounded export/cache phone sequence is complete; full release readiness remains pending.

## Verified result

[Codemagic delivery 6b1e200ddbc5e11544798837](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e200ddbc5e11544798837) completed successfully in 4 minutes 57 seconds at reviewed delivery commit `9cc24f525ef369f121558db30210beb9b1ef65c4`.

| Check | Result |
| --- | --- |
| Signed candidate | `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66` |
| App | SOLAPATH Staging, `6845691284`, `com.rfgforge.solapath.staging` |
| Apple build | `990eaf7e-a330-4f13-b7b4-92452daf1478`, version 0.3.1, build 308 |
| Audience | Existing SOLAPATH Staging - Owner group; one retained tester; zero individual testers |
| Distribution | Internal only; automatic distribution disabled; no public link; prior group assignments preserved |
| Operations | One accepted upload and one owner-group assignment; no new compilation or signing in delivery |
| Delivery safeguards | 25/25 checks passed on the worker |

The owner explicitly approved publishing this encrypted transfer file to the existing public repository, keeping its key outside Git and providing it only to Codemagic. The published encrypted blob matched the locally verified envelope. Neither the key nor plaintext IPA was committed. After successful delivery, the temporary workflows, delivery helpers and encrypted artifact were removed from the branch tip; the approved encrypted artifact remains in Git history. Existing workflows were restored byte-for-byte to the prior baseline.

## Package and receipt verification

The single [signed run](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e1c70dbc5e1154479872d) completed in 1 minute 58 seconds. The exact 7,912,306-byte IPA has SHA-256 `b628a5c976ff342cc4339f5521118dba37d39df53566d15469aa61ced571dc5c`. Independent inspection matched all 23 source inputs, seven packaged web files, staging configuration, bundle and profile identity. The delivery worker verified the authenticated envelope and IPA hash, then repeated native signature, provisioning, entitlement and resource checks before upload.

The [signed receipt](../tests/subscriptions/evidence/A17-V5-SIGNED-BUILD308-RECEIPT-2026-12-12.json), [independent package comparison](../tests/subscriptions/evidence/A17-V5-SIGNED-BUILD308-INDEPENDENT-2026-12-12.json), [owner preflight](../tests/subscriptions/evidence/A17-V5-BUILD308-PREFLIGHT-2026-12-12.json), [accepted-upload record](../tests/subscriptions/evidence/A17-V5-BUILD308-UPLOAD-PROGRESS-2026-12-12.json) and [final delivery receipt](../tests/subscriptions/evidence/A17-V5-BUILD308-DELIVERY-2026-12-12.json) are retained unaltered. Downloaded receipt ZIP SHA-256: `934e9c1a7ecb69373e4100add494471aadfddff3f607afb9dad705416684ffb7`; final receipt SHA-256: `4fa1dc60faff0cc4b5e96590f18a3dad3b1c63fbb7ee791f7b471c4f076c71bc`.

Delivery completed at `2026-12-13T04:38:18.645Z` (December 12, 10:38 p.m. Central). A transient Apple read was retried; upload and assignment were not retried. The final inventory confirmed the unchanged owner audience and preservation of all prior group assignments.

## Completed device milestone

The owner installed Build 308 and completed the bounded English/Spanish export and controlled cache sequence. A/B/C exports independently matched all 62 categories with 4,078 / 61 / 62 records. The cache report matched this signed package and passed both resume and restart observations with controls preserved. The owner confirmed Finish check and signed-out status; final read-only server verification found unchanged data and zero sessions or refresh-token rows. The [device qualification record](../tests/subscriptions/A17-V5-BUILD308-DEVICE-QUALIFICATION.md) distinguishes independent comparisons, owner reports and remaining limits. Build 305's prior v4 evidence remains historical.

The remaining relation reviews, store scopes, retention decisions, A-03 expiration attribution, genuine StoreKit purchase/restore/lifecycle checks, recovery proof and product/rights/privacy decisions remain open.
