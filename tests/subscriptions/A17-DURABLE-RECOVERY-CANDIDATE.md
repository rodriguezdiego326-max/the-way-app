# Durable recovery candidate — first offline transcription slice

Baseline: owner-reported physical Build 341 screen check PASS (signed source
dcce1576e98d285108e8fa50bd764635408c8636). This branch does not replace Build
341, modify the earlier signed IPA, or authorize a new signing or Apple upload.

## Recovery policy

* Before native preparation or remote registration, write a bounded owner/recording/job
  intent. The native temporary folder uses that exact job UUID. A missing,
  malformed or unwritable journal fails closed, rather than issuing an untracked request.
* The active screen owns its in-process work until it settles. Reopening an abandoned
  job or foreground recovery performs cleanup only, never an automatic transcription.
  Concurrent foreground and screen recovery share one exact-job closure.
* Close the exact active job row before removing part rows and temporary cloud audio.
  On sign-out or failure, retain the intent; only the original owner can confirm
  remote closure. Original recordings and already-persisted transcripts remain.
* Persist a part-dispatch marker before invoking the existing Edge handler. Ambiguous
  errors do not clear it. Retry can recover an exact persisted part, but cannot send
  that unconfirmed part again; the only proven pre-dispatch exception is the shipping
  handler's 404 audio_missing response. Explicit cancellation can close the job.
* At native process startup (once, locked before any export), sweep UUID-named
  directories only under the dedicated temporary transcription cache; skip symlinks,
  regular files, unknown names and the separate original-recording directory.
* Recovery metadata is IDs and a bounded part index only; it is owner-scoped in the
  local-device export and removed on confirmed account closure, not ordinary sign-out.

## Qualification scope and limits

The exact existing release and native CI workflows are enabled on this branch.
The 18-case screen driver adds a no-live-job restart model with native parts and a
saved transcript, lost response with exact persisted result, and an ambiguous
request that may not be repeated. Desktop integration adds peer-owner controls,
journal write failure and session loss after local persistence. The new journal
unit suite checks failure-closed storage and concurrency. All backend/service
responses are synthetic; no live provider call, microphone, hosted mutation,
production or public distribution is authorized.

This is **not** a full durable-recovery qualification. It is a single-device
WebView journal and conservative cleanup design, not server-side exactly-once
provider dispatch. A crash after a successful provider request but before server
persistence can lose that unsaved result; no automatic replay is allowed. An
explicit new transcription after confirmed cancellation is a new request.
Native cache startup cleanup must be compiled/exercised on iOS. The seeded
restart scenario is not an actual OS process kill. An unfinished original
microphone recording with no IndexedDB metadata is not deleted or reassigned by
this implementation; owner-bound capture/file handoff and real termination/relaunch
tests are a separate required slice. No retention-policy change is made.
