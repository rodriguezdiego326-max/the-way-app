# Build 308 owner-only TestFlight delivery

December 12, 2026 · Central time

The owner approved one new signed v5 staging build and owner-only TestFlight delivery after package verification. The single signed run completed successfully: [Codemagic 6b1e1c70dbc5e1154479872d](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1e1c70dbc5e1154479872d), duration 1 minute 58 seconds. Version 0.3.1 (308) uses exact candidate `93cac4561d0fcbd3a71dd4c75bc8abc2aeb07f66`. This delivery workflow reuses that IPA and performs no compilation or signing.

## Package verification

The signed receipt records successful native compile, signing, provisioning and packaged-source verification. The downloaded IPA is 7,912,306 bytes with SHA-256 `b628a5c976ff342cc4339f5521118dba37d39df53566d15469aa61ced571dc5c`, exactly matching that receipt. Independent inspection matched all 23 source inputs and all seven packaged web files to a locally reproduced build with the V2 public configuration. Bundle, version and distribution profile identity also match. The native codesign check runs again on the delivery worker before upload.

The [signed receipt](../tests/subscriptions/evidence/A17-V5-SIGNED-BUILD308-RECEIPT-2026-12-12.json) and [independent comparison](../tests/subscriptions/evidence/A17-V5-SIGNED-BUILD308-INDEPENDENT-2026-12-12.json) retain the hashes and verification boundaries. Physical-device qualification and full release readiness remain pending.

## Delivery scope

The manual controls run only from `codex/staging-v5-owner-delivery`, at the exact reviewed commit whose parent is `b66d1869e5918283b080e894bc3620308776ce27`. Existing Codemagic workflows are unchanged. The helper is adapted from the verified Build 305 delivery implementation; tests exercise the new pinned artifact and build bindings.

An AES-256-GCM envelope carries only this IPA. The random decryption key stays outside Git and is supplied to the authorized Codemagic worker. Both ciphertext and plaintext hashes are pinned. The worker checks staging app `6845691284`, the existing one-person internal owner group `2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7`, the retained tester identity, automatic distribution disabled and no public link. The target build and any newer build must be absent before upload. Prior group assignments must be preserved.

One upload attempt is permitted, followed by read-only processing checks. Owner assignment is one POST for the accepted build ID. Final evidence must establish `VALID`, `INTERNAL_ONLY`, `IN_BETA_TESTING`, zero individual testers and the unchanged owner audience. Neither upload nor assignment is retried after an uncertain response; inspect Apple first and complete the accepted build without uploading again if needed.

Temporary workflows and transfer controls are removed after successful delivery. No new users, public release, production changes or additional signed build are part of delivery. After owner installation, qualify the 62-category / 488-field v5 export on the phone; Build 305's earlier v4/cache passes remain separate evidence.
