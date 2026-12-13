# Build 305 owner-only TestFlight delivery

Status: prepared locally; encrypted transfer and delivery have not run.

The existing signed version 0.3.1 (305) adds the signed-out temporary-cache observation screen. Its source is `ac7e1f5c416e9909aca063e5e93d0da455bbc7fd`. This delivery uploads that exact verified IPA and makes it available only to the existing SOLAPATH Staging owner group. It does not compile or sign another app.

## Exact package

- Signed build: [Codemagic 6b1ddb2cdbc5e1154479747c](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1ddb2cdbc5e1154479747c).
- IPA: 7,910,921 bytes; SHA-256 `969b7474c8f27e14b8e866a584e43e6ed5260a4eb636e8d67d3df4214a8a7a14`.
- Signed receipt: SHA-256 `283135573573856ee488168f86d850479cdd40d3a897161d23dcd991503a62e2`.
- AES-256-GCM envelope: 7,910,949 bytes; SHA-256 `5ab62be0eb538d5c81ea10c43c00679e5364932be9172027f5d14074b899b930`.
- The one-use decryption key stays outside Git. If approved, the ciphertext enters Git history and the key is supplied only to the Codemagic delivery run. The signed plaintext IPA is not committed or published as a delivery artifact.

## Execution boundaries

The manual inspection and delivery workflows require the exact reviewed commit on `codex/staging-305-delivery`, with immediate parent `b1d3e9c2c022775138c4efed0fde0b593ec1e10b`. Existing workflows are byte-identical to that parent.

Before uploading, delivery verifies the signed receipt and IPA, the native resources and Apple signature/profile, staging app `6845691284`, and the exact one-person internal group `2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7`. Automatic distribution and public access must be off. The target and any newer build must be absent. A second fresh inventory must preserve the audience and all prior group builds.

The upload command permits one attempt. Processing is polled with read-only requests. Owner assignment is one POST for the accepted build ID, followed by read-only verification of `VALID`, `INTERNAL_ONLY`, `IN_BETA_TESTING`, zero individual testers, and the unchanged owner plus prior builds. Neither upload nor relationship mutation is retried after an uncertain response. If a run stops after starting upload, inspect Apple before any subsequent action; do not rerun delivery against a possibly accepted build.

Temporary Apple GET transport, 429 and 5xx failures have at most three attempts. Authorization failures, malformed or oversized responses, credential errors and every mutation stop immediately. Outputs contain sanitized JSON receipts only.

## Validation and limits

All 25 offline delivery checks passed with the network guard enabled. Tests cover changed artifacts and audience, duplicate uploads, prior-build preservation, uncertain mutations, processing failures, scoped API requests and bounded read retries. The actual encrypted envelope was also decrypted locally and matched the independently verified IPA byte-for-byte. YAML parsing, Python syntax and the unchanged existing workflows passed review.

Codemagic's official implementation decrements the configured `retries` value before the first attempt; `--altool-retries 1` therefore permits one attempt, with no retry. Reviewed files: [publish action](https://github.com/codemagic-ci-cd/cli-tools/blob/master/src/codemagic/tools/app_store_connect/actions/publish_action.py) (Git blob `ea1ffbad7de8424805aa6300785b4747cd79983f`) and [altool wrapper](https://github.com/codemagic-ci-cd/cli-tools/blob/master/src/codemagic/models/altool/altool.py) (Git blob `4d37cb91113cbf13c615033a1f90989313590004`).

No current Apple inventory has been read by this controller yet. No encrypted artifact has been transferred, and no Apple upload or owner assignment has occurred. The runtime gates must pass before those actions. The original signing approval is consumed by Build 305; fresh approval covers this exact encrypted transfer and one owner-only delivery.

After verified delivery and owner installation, leave Staging signed out. Run the resume and restart checks, save the diagnostic report, then finish the check. Physical-iPhone qualification and production release readiness remain pending.
