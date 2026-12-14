# Owner-only longer audio qualification

This candidate follows Build 332's physical-iPhone multipart PASS. It bundles two
original, generated 390-second recordings, one English and one Spanish. The phone
uses the shipping AVFoundation splitter and the shipping transcription job runner.
The first part spans 0–363 seconds; the second spans 357–390 seconds. A complete
sentence lies within the six-second overlap. No microphone or recording library is
available in this isolated bridge.

The signed app verifies each bundled source SHA, native export duration, size and
boundaries, then remembers each exported SHA before upload. AAC exports can vary
between devices, so the temporary server validates fixed account, jobs, paths,
part count, duration header, size and context rather than pretending a Mac AAC hash
attests an iPhone export. Server header validation is not independent content
attestation. The private synthetic account and signed source are the content boundary.

Four one-use provider slots cover the two parts in each language. The English flow
intentionally stops before dispatching part two, resumes without repeating part
one, checks all paragraphs and the overlap, deletes temporary rows and audio, and
signs out. No real provider request is made during build or simulator verification.
The backend remains retired until the owner installs the verified candidate and
a new short test window is opened under the existing total $1 provider budget.

Run offline checks with `node --import ./tests/subscriptions/offline-network-guard.mjs
--test tests/recorder-ios/longform/*.test.mjs`. The Codemagic
`solapath-ios-longform-device` workflow also builds and opens the exact unsigned
simulator candidate before signing an internal-only staging IPA. Its receipt is
not a physical-device PASS. Public release and the production app remain separate.
