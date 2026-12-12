# A-17 v4 native integration verification — December 12, 2026

The v4 staging integration is implemented and its unsigned simulator qualification passed at `68c6aca610e4ccddbb2ac6fe9d92e4e25168683e`. Signed candidate creation has not started. Installed staging Build 296 remains the previous v3 candidate. This milestone does not establish physical-iPhone qualification or full A-17 release readiness.

## Verified results

| Check | Result |
| --- | --- |
| Local native integration, transport, UI and delivery checks | 105/105 |
| Independent core regression selection | 399/399 |
| New local v4 JSON file checker | 12/12 |
| Local Python packaging checks | 5/5 |
| TypeScript and changed-source lint | PASS |
| CI native-focused Node and Python checks | 105/105 and 5/5; repeats of the local checks |
| Unsigned simulator compilation | PASS |
| Real native filesystem and lifecycle checks | 14/14 |

The isolated client selects the 50-category collector from genuine staging Run #19. Its four collection modules are byte-identical to `0b1ed4e0eaa689b1accf7424322fe9cb700b3b9c`. The device transport permits only the additional owner-bound, argument-free push-export RPC. The normal application retains its existing default collector.

The simulator payload is generated through the actual SDK, device transport and collector using an offline provider. It contains all 50 categories, including 1,005 push registrations and 1,005 delivery records. The host compares every exported byte. Temporary file delivery, app lifecycle cleanup and the dependency lockfile are byte-identical to signed Build 296 source `52037ad4b5586e74b3685237d557dadb653f14df`.

The 14 passing cases cover startup, foreground and relaunch sweeps; completed and canceled shares; share, partial-write and stat errors; abort during sharing; sweep while a file is active; cleanup failure with retry; interrupted-write recovery; and preservation of unrelated files and saved copies. The filesystem plugin and application lifecycle are real. Share callbacks and the remote data provider are simulated. UIKit gestures, native WebView hosted Auth and physical-iPhone cache state remain unverified for v4.

## Evidence

- [GitHub run 49018997785](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49018997785), attempt 1, job `150775850971`, concluded `success`.
- Simulator checks completed at `2026-12-12T20:05:02.818Z` (2:05 p.m. Central).
- Artifact `16636675781`, `staging-native-cache-49018997785`, 12,712 bytes, expires December 19, 2026.
- Artifact SHA-256: `e090b76d2dba6c16c8b991846e0c476dcbe797e4cf6beeb586ec5d74b93d9bdc`.
- Receipt SHA-256: `4c8a494ef5f708f10f5559166e73fda0e01ddcf6a4321b45a1202557f9ab5b6f`.
- The receipt and consolidated results are retained in `tests/subscriptions/evidence/A17-V4-NATIVE-CACHE-RECEIPT-2026-12-12.json` and `A17-V4-NATIVE-OFFLINE-2026-12-12.json`.
- Downloaded artifact digest, manifest digest, payload digest and all 24 harness input hashes were verified locally.

No hosted sign-ins or database writes were performed during this native milestone. The preceding genuine hosted qualification remains Run #19; it is not counted as a new run here.

## Prepared signed candidate

Codemagic workflow `solapath-ios-staging-export` is prepared on `codex/a17-push-export-v4` at exactly `68c6aca610e4ccddbb2ac6fe9d92e4e25168683e`. Its inputs contain only the existing public staging key, the three existing synthetic actor IDs and the reviewed source commit. No passwords or privileged keys are included.

The run would use the existing Apple staging integration and signing profile to produce an internal-testing-only IPA and sanitized verification receipt. It checks staging identity, source/resource hashes, signing, entitlements and build-number freshness. The workflow has no Apple upload or TestFlight distribution step.

Automatic approval review rejected the start before execution because the retained approval covered one unsigned simulator check, not a signed build. Explicit approval for this one signed Codemagic build is required. No signed build, Apple upload or distribution occurred.

The evidence and file-checker changes are published separately on `codex/a17-v4-native-evidence`, leaving the runnable candidate branch at the exact simulator-tested commit. After approval, create and verify that signed candidate before preparing any owner-only TestFlight delivery or physical-device tests. A-03 expiration evidence, A-17 retention closure and Apple purchase readiness remain separate gates.
