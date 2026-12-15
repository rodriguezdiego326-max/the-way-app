# Owner-only Sermon Assistant screen candidate

This isolated staging target composes the shipping recording detail and
transcript screens, hooks, transcription client, queue and IndexedDB store from
Build 341 physical-pass source dcce1576e98d285108e8fa50bd764635408c8636 with the first durable-recovery changes. The bundle metafile and
receipt pin all required shipping modules by SHA-256. Account/service/provider
responses are in-process synthetic fixtures. No Supabase client or provider
endpoint is bundled. Content Security Policy refuses network connections.

The actual native splitter, upload task registry and cache cleanup run against
original generated English and Spanish 390-second sources. Only a dedicated
URLProtocol transport replaces networking, intercepting every upload without any
fallback. The native upload cancellation scenario holds a real upload until native cancellation
settles. Generated native paths, IndexedDB and localStorage are isolated by the
source commit; only three allowlisted generated recording files are accessible.
All microphone and recording methods are omitted from the generated bridge.

Eighteen automated cases cover English/Spanish consent, completion, persistence,
cleanup-only retries, interruption, leaving during preparation/worker/upload,
account isolation, completed cleanup queues, recording deletion, IndexedDB write
failure, duplicate taps, clipboard denial, abandoned-job cleanup with saved text,
a lost response after persisted text, and refusal to repeat an unconfirmed request.
The added restart model reconstructs persisted state with no live job; it does not
kill and relaunch the OS process. Browser-driver rehearsal uses fake native
boundaries; the simulator gate executes the same driver with native splitting,
URLSession tasks, WebKit and IndexedDB. The signed package must also pass that
simulator gate on its exact generated resources before signing can finish.

The owner taps **Run screen check** once after installation. The app operates the
actual screens automatically and records a bounded PASS/STOPPED receipt with
source/build identifiers. Only the owner screenshot can establish its physical
result. The simulator runs automatically. Each case verifies preservation of its
original and peer fixtures before the harness removes only its generated files.
The account-switch case intentionally leaves old-owner simulated service rows
until fixture teardown; a separate owner-bound recovery case tests abandoned-job cleanup.

This does not establish live provider behavior, hosted Auth/RLS/Storage,
production account sign-out, real microphone capture, process death/background
recovery, every Insights/Study screen, Apple purchases or general release
readiness. No provider budget or live staging window is used. The existing
owner-only delivery/encryption checks and audience restrictions still apply.
