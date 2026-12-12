# A-17 v4 native integration verification — December 12, 2026

The v4 staging integration, unsigned simulator qualification and signed internal Build 299 passed at `68c6aca610e4ccddbb2ac6fe9d92e4e25168683e`. The signed IPA is verified and has not been uploaded to Apple or distributed. Installed staging Build 296 remains the previous v3 candidate. This milestone does not establish physical-iPhone qualification or full A-17 release readiness.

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
| Signed internal staging Build 299 | PASS; not uploaded |
| Downloaded IPA and independently rebuilt web assets | SHA-256 matched; 7/7 packaged web files matched |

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

## Verified signed candidate

The user explicitly approved one signed staging build at `68c6aca`. Codemagic workflow `solapath-ios-staging-export` completed run `6b1daa64dbc5e115447961bf` on `codex/a17-push-export-v4` at exactly `68c6aca610e4ccddbb2ac6fe9d92e4e25168683e`, producing version `0.3.1` Build `299` in 2 minutes 23 seconds. Its inputs contained only the existing public staging key, the three existing synthetic actor IDs and the reviewed source commit. No passwords or privileged keys were included.

The Mac workflow verified staging identity, source/resource hashes, code signing, provisioning profile, entitlements and build-number freshness. Its regression selection passed 38/38 checks and TypeScript passed. Repository-wide lint completed with zero errors and seven existing warnings. The workflow has no Apple upload or TestFlight distribution step; its Publishing stage stored the two build artifacts only.

The downloaded 7,906,891-byte IPA matches the receipt's SHA-256 `4468db3316e09bda0461ba0dad33c748f972df627892aa8a1bbad30bbbbc43c7`. All seven packaged web files exactly match an independent local build using the reviewed source and same public configuration. The local review also confirmed staging bundle/version, four allowed native plugins, restricted native capabilities and the privacy manifest. This local inspection supplements the Mac signature checks; it does not claim physical-device execution.

The signed receipt is `tests/subscriptions/evidence/A17-V4-SIGNED-BUILD299-RECEIPT-2026-12-12.json`, SHA-256 `57382f4ddafb516165a0812b62cce9bcf3daf871170a9d0c8ff349aebec750ee`. The separate review record captures the downloaded artifact and local comparisons. The IPA is retained privately and is not committed to this repository.

The evidence and file-checker changes are published separately on `codex/a17-v4-native-evidence`, leaving the runnable candidate branch at the exact simulator-tested and signed commit. The next delivery step is an owner-only TestFlight upload of the verified Build 299 IPA, followed by physical-device checks. That approval covered signing only; follow-up delivery work is recorded below. A-03 expiration evidence, A-17 retention closure and Apple purchase readiness remain separate gates.


## Owner-only delivery follow-up

The subsequent owner request to continue to the next milestone advanced the exact existing IPA to delivery preparation. Read-only Codemagic inventory run `6b1daf33dbc5e115447963d3` passed at `3afb54c8c2a86f6237666f3116855eb7addfa69e`: Build 299 was absent, the existing internal owner group had one pinned tester, and automatic distribution was disabled. Twenty delivery checks passed.

Delivery run `6b1dafc8dbc5e115447963fc` stopped at the artifact transfer before signature re-verification or upload. Its retained receipts contain the successful owner preflight and `artifact_download_failed`; no upload was started. The corrected local control commit `7b0a5effdaae3b59d09f59d27555c02470c154cc` instead transfers an AES-256-GCM encrypted copy, with the one-use key outside Git. Its 21 checks passed, and decryption recovered the original 7,906,891 bytes and signed IPA hash exactly.

Automatic approval review rejected publishing the encrypted IPA to GitHub because the TestFlight scope did not authorize repository publication of the binary. The ciphertext would remain in repository history. The corrected control commit is unpublished, no retry was launched, and the remote delivery branch remains at `3afb54c`. Approval of that specific transfer is pending. No additional signed build, Apple upload, owner assignment or physical-device qualification occurred. The inventory, first-attempt failure and delivery-review receipts are retained alongside this evidence.
