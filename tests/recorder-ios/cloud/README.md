# Owner iPhone transcription check

This isolated Staging target uses the real app job, retry and cleanup code with a memory-only transcript store, dedicated tables and the native uploader. It copies two fixed synthetic AAC fixtures into the cache instead of recording or encoding. Only a staging publishable key is compiled in. The operator enters the synthetic Account A password on the phone.

1. Qualify the reviewed commit with cloud-device.yml. Sign using solapath-ios-cloud-device on codex/a17-cloud-device, then verify the exported receipt. Signing does not distribute the app. Limit any separately approved TestFlight delivery to the existing owner group.
2. After installation and operator readiness, check the remaining approved budget and staging-only credential. Confirm empty sessions, objects and policies and the private 1024-byte baseline. Record original table fingerprints.
3. Render deviceWindow in window.mjs from the repo root with a UTC deadline less than 30 minutes away. Use only the staging project identified in fixtures.mjs. Deploy the returned edge as a17-direct-speech with internal getUser authentication and run its paired sql once. The cancellation job is allowed to upload but cannot claim a provider slot. Never use the two-job SQL alone for this build.
4. Run once. The first upload is cancelled before provider dispatch. English is interrupted before dispatch and retried. English and Spanish each have one provider slot, even if the outcome is ambiguous. Confirm both phrases, removal, ten-second delayed check and sign-out. On failure inspect slots and leftovers before any further attempt. Do not reset consumed slots for retries.
5. Check the isolated tables and private bucket, then retire with tests/subscriptions/transcription-cleanup/hosted/direct-retire.sql and deactivate the temporary function. Verify original fingerprints, restored limits, no sessions, tokens, policies or objects. Record sanitized results only.

This check does not certify microphone capture, production data access, or real-world recognition accuracy.
