# A-17 v4 native integration verification — December 12, 2026

The v4 staging integration, unsigned simulator qualification and signed internal Build 299 passed at `68c6aca610e4ccddbb2ac6fe9d92e4e25168683e`. The exact signed IPA is now accepted by Apple and available as Build 299 to the existing one-person internal TestFlight owner group. The owner reports “299 installed” and all six functional checks passed. Five returned files independently match their expected records: A in English and Spanish has 50 categories and 3,062 rows; B, C and C’s retry each have 50 categories and 50 rows. A read-only staging check independently confirms zero sessions and zero refresh-token rows for all three actors after Test 6. Account switching, share-sheet gestures and sign-out/relaunch UI are owner-reported. Direct physical-iPhone cache inspection remains pending, so full device qualification is not established. This milestone does not establish physical-iPhone qualification or full A-17 release readiness.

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
| Signed internal staging Build 299 | PASS; owner-only TestFlight delivery verified |
| Owner-completion regression checks | 31/31 local and 31/31 CI; CI repeats the local set |
| Downloaded IPA and independently rebuilt web assets | SHA-256 matched; 7/7 packaged web files matched |

The isolated client selects the 50-category collector from genuine staging Run #19. Its four collection modules are byte-identical to `0b1ed4e0eaa689b1accf7424322fe9cb700b3b9c`. The device transport permits only the additional owner-bound, argument-free push-export RPC. The normal application retains its existing default collector.

The simulator payload is generated through the actual SDK, device transport and collector using an offline provider. It contains all 50 categories, including 1,005 push registrations and 1,005 delivery records. The host compares every exported byte. Temporary file delivery, app lifecycle cleanup and the dependency lockfile are byte-identical to signed Build 296 source `52037ad4b5586e74b3685237d557dadb653f14df`.

The 14 passing cases cover startup, foreground and relaunch sweeps; completed and canceled shares; share, partial-write and stat errors; abort during sharing; sweep while a file is active; cleanup failure with retry; interrupted-write recovery; and preservation of unrelated files and saved copies. The filesystem plugin and application lifecycle are real. Share callbacks and the remote data provider are simulated. The simulator alone does not establish UIKit gestures, native WebView hosted Auth or physical-iPhone cache state. The owner reports and server evidence below supplement those limits; direct physical-iPhone cache inspection remains unverified.

## Evidence

- [GitHub run 49018997785](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49018997785), attempt 1, job `150775850971`, concluded `success`.
- Simulator checks completed at `2026-12-12T20:05:02.818Z` (2:05 p.m. Central).
- Artifact `16636675781`, `staging-native-cache-49018997785`, 12,712 bytes, expires December 19, 2026.
- Artifact SHA-256: `e090b76d2dba6c16c8b991846e0c476dcbe797e4cf6beeb586ec5d74b93d9bdc`.
- Receipt SHA-256: `4c8a494ef5f708f10f5559166e73fda0e01ddcf6a4321b45a1202557f9ab5b6f`.
- The receipt and consolidated results are retained in `tests/subscriptions/evidence/A17-V4-NATIVE-CACHE-RECEIPT-2026-12-12.json` and `A17-V4-NATIVE-OFFLINE-2026-12-12.json`.
- Downloaded artifact digest, manifest digest, payload digest and all 24 harness input hashes were verified locally.

No hosted sign-ins or database writes were performed during the simulator milestone. Subsequent owner-operated device tests used the existing staging accounts, and the post-device check below was read-only. The preceding automated hosted qualification remains Run #19; it is not counted as a new run here.

## Verified signed candidate

The user explicitly approved one signed staging build at `68c6aca`. Codemagic workflow `solapath-ios-staging-export` completed run `6b1daa64dbc5e115447961bf` on `codex/a17-push-export-v4` at exactly `68c6aca610e4ccddbb2ac6fe9d92e4e25168683e`, producing version `0.3.1` Build `299` in 2 minutes 23 seconds. Its inputs contained only the existing public staging key, the three existing synthetic actor IDs and the reviewed source commit. No passwords or privileged keys were included.

The Mac workflow verified staging identity, source/resource hashes, code signing, provisioning profile, entitlements and build-number freshness. Its regression selection passed 38/38 checks and TypeScript passed. Repository-wide lint completed with zero errors and seven existing warnings. The workflow has no Apple upload or TestFlight distribution step; its Publishing stage stored the two build artifacts only.

The downloaded 7,906,891-byte IPA matches the receipt's SHA-256 `4468db3316e09bda0461ba0dad33c748f972df627892aa8a1bbad30bbbbc43c7`. All seven packaged web files exactly match an independent local build using the reviewed source and same public configuration. The local review also confirmed staging bundle/version, four allowed native plugins, restricted native capabilities and the privacy manifest. This local inspection supplements the Mac signature checks; it does not claim physical-device execution.

The signed receipt is `tests/subscriptions/evidence/A17-V4-SIGNED-BUILD299-RECEIPT-2026-12-12.json`, SHA-256 `57382f4ddafb516165a0812b62cce9bcf3daf871170a9d0c8ff349aebec750ee`. The separate review record captures the downloaded artifact and local comparisons. The plaintext IPA is retained privately. The owner explicitly approved an encrypted transport copy in Git history; its key was kept outside GitHub. The encrypted package and temporary delivery controls were removed from the branch tip after delivery.

The evidence and file-checker changes are published separately on `codex/a17-v4-native-evidence`, leaving the runnable candidate branch at the exact simulator-tested and signed commit. The next step is physical-iPhone v4 verification of the owner-only TestFlight build. The original approval covered signing only; subsequent delivery authorization and evidence are recorded below. A-03 expiration evidence, A-17 retention closure and Apple purchase readiness remain separate gates.


## Owner-only TestFlight delivery completed

The owner explicitly approved the encrypted GitHub transfer from `7b0a5effdaae3b59d09f59d27555c02470c154cc` and one owner-only delivery. The connected GitHub service published the identical tree `0524f2fbe39dc43547b8499de97a4c250635bccb` as `3d5c61306ddea4b10ba0584013c58dc09aaace7d`; only commit metadata differs. The candidate source stays pinned to `68c6aca`.

Read-only inventory run `6b1daf33dbc5e115447963d3` verified the one-person owner group and absence of Build 299. The first delivery attempt, `6b1dafc8dbc5e115447963fc`, stopped before upload because the retained artifact link could not be downloaded. The approved encrypted transfer recovered the original IPA byte for byte and passed signature re-verification. Upload run `6b1db2badbc5e1154479653d` then recorded `UPLOAD_ACCEPTED_PROCESSING`, but its subsequent processing check failed. No second upload was attempted. Read-only run `6b1db404dbc5e115447965c8` independently verified that the accepted build was valid, internal-only, version 0.3.1, and ready for beta testing.

Completion run [6b1db523dbc5e11544796630](https://codemagic.io/app/6a873baf8b77c8db0eea5054/build/6b1db523dbc5e11544796630) passed at `63579b7647a9d6ca4d0f8c1dcb77bd07b5a4a7a0`. It assigned only accepted Apple build `e8972096-50b6-4132-9e11-26dd8972bdee` to `SOLAPATH Staging - Owner`, then rechecked the app, version, tester identity and prior group build membership. Apple reported `IN_BETA_TESTING` at `2026-12-12T20:59:42.319Z` (2:59 p.m. Central). The existing group has exactly one tester, automatic distribution remains disabled, and there are zero individual testers. This completion run uploaded nothing and created no signed build. Across delivery there was one accepted IPA upload and one owner assignment.

All 31 completion and delivery checks passed locally and again in CI; repetitions are not added to the distinct test count. The completion receipt SHA-256 is `ba65d81633c5ae051f25fc8e06ec8a8046eb5659b776dfe83aaf2345dbb7347b`; its downloaded artifact SHA-256 is `dd0288a903a635d10d1ade79fa613e1e06ece473abb631a36decd8a4d3ff9acb`. Raw sanitized inventory, upload-accepted, failure and completion receipts are retained in `tests/subscriptions/evidence/A17-V4-BUILD299-*.json`.

The temporary delivery workflows, helper scripts and encrypted transport package have been removed from the branch tip, restoring the original Codemagic configuration byte for byte. Approved ciphertext remains in Git history. Main, the runnable candidate branch, production and database state were not changed by delivery.

The owner confirmed **SOLAPATH Staging 299 installed** and **Test 1 passed**. The saved English account A JSON was independently validated at `2026-12-12T21:16:24.776Z` (3:16 p.m. Central): all 50 categories and all 3,062 expected rows matched exactly, including 1,005 push registrations and 1,005 delivery records. The 954,972-byte file has SHA-256 `d66ec49a54c21d87e8c7e697980ab3c316c55c2c7650bdff631bfb196d49c725`. Its canonical formatting, manifest, timestamp, row counts and every exported value passed. Expectations were regenerated from the retained fixture input and matched the previously installed fixture digest; they were not inferred from the uploaded file. Account B and C expectations rejected this file. This comparison does not establish the on-device account-switching check.

The sanitized receipt is `tests/subscriptions/evidence/A17-V4-BUILD299-TEST1-2026-12-12.json`. The UI and Save to Files outcome are owner-reported; the JSON does not itself attest the app build or selected language. Test 2 now records the Spanish owner report and a separately verified fresh export, as detailed below. Tests 5 and 6 below record share cancellation/retry and sign-out/relaunch with independent server cleanup verification. Tests 3 and 4 below record the A-to-B-to-C switching checks. Native cache inspection, A-03 expiration attribution, A-17 retention closure and Apple purchase readiness retain their separate evidence requirements. Test 1 does not establish full physical-device qualification or release readiness.


## Test 2 — Spanish export

The owner reported **Test 2 passed** after the Spanish export instructions. Independent validation at `2026-12-12T21:25:58.121Z` matched all 50 categories and every one of account A’s 3,062 expected records, including 1,005 push registrations and 1,005 delivery records. The 954,972-byte returned file has SHA-256 `0512a00a3cdd34031ea454f24c5d709e943383ef3a0808f4b8e0b73d7058d898`. Its export timestamp advanced from `2026-12-12T21:12:08.031Z` to `2026-12-12T21:24:06.909Z`; all other parsed JSON content is identical to Test 1. Canonical formatting, the complete manifest, freshness and all values passed against expectations regenerated from the previously installed fixture, with the fixture and collector hashes checked. Account B and C expectations rejected the file.

The sanitized receipt is `tests/subscriptions/evidence/A17-V4-BUILD299-TEST2-2026-12-12.json`. Spanish UI behavior and Save to Files are owner-reported; the file does not itself attest the selected language or build. Test 3 now records the owner-reported A-to-B switch and a separately verified account B export, as detailed below. Test 4 below records account C; the remaining device checks are pending.


## Test 3 — Account A to B

The owner reported **Test 3 passed** after instructions to leave account A, select English, sign into B, confirm Request Data Export as the initial screen, and save a new export. Independent validation at `2026-12-12T21:29:55.322Z` matched all 50 categories and every one of account B’s 50 expected records, including one push registration and one delivery record. Each category contains exactly one expected row. The 21,954-byte file has SHA-256 `0c7f6f530f5647e637a3e20492eb9dd08cd11d10ba042680f1e80d26a484cf7b` and export timestamp `2026-12-12T21:27:44.793Z`, later than Test 2. Canonical formatting, the complete manifest, freshness and all values passed against the previously installed fixture. Its input, expected-data digest and collector hashes were checked. Account A and C expectations rejected this file.

The sanitized receipt is `tests/subscriptions/evidence/A17-V4-BUILD299-TEST3-2026-12-12.json`. The account-switching steps and initial UI state are owner-reported; the file independently establishes exact account B content without unexpected rows. It does not attest physical cache deletion or all account transitions. Test 4 below records the owner-reported B-to-C switch and exact account C file match. Test 5 below records share cancellation and retry. Test 6 below records sign-out/relaunch; direct physical cache inspection and the separate release gates remain pending.


## Test 4 — Account B to C

The owner reported **Test 4 passed** after instructions to leave B, sign into C, confirm Request Data Export as the initial screen, and save a new export. Independent validation at `2026-12-12T21:33:43.970Z` matched all 50 categories and every one of account C’s 50 expected records, including one push registration and one delivery record. Each category contains exactly one expected row. The 21,950-byte file has SHA-256 `8b122e7a15964fdd4ded6f75b065bd1f495191ad4ac4f5369c23b2d0630e041e` and export timestamp `2026-12-12T21:31:50.354Z`, later than Test 3. Canonical formatting, the complete manifest, freshness and all values passed against the previously installed fixture. Its input, expected-data digest and collector hashes were checked. Account A and B expectations rejected this file.

The sanitized receipt is `tests/subscriptions/evidence/A17-V4-BUILD299-TEST4-2026-12-12.json`. Tests 1–4 now cover returned files from all three actors and owner-reported A-to-B-to-C switching. Each file matches its own actor’s expected records without unexpected rows. The files do not attest physical cache deletion or every possible transition. Test 5 below records the owner-reported cancellation/retry sequence and independent validation of the saved file. Test 6 below records sign-out/relaunch; physical cache inspection and separate release gates remain pending.


## Test 5 — Cancel sharing and retry

The owner reported **Test 5 passed** after instructions to dismiss account C’s iOS share sheet without saving, confirm no error and a usable download button, then open the share sheet again and save to Files. Independent validation at `2026-12-12T21:37:33.584Z` matched all 50 categories and all 50 expected account C records. The 21,950-byte retry file has SHA-256 `8b122e7a15964fdd4ded6f75b065bd1f495191ad4ac4f5369c23b2d0630e041e`, identical to Test 4, and a new filename. The preserved `2026-12-12T21:31:50.354Z` timestamp and byte-identical contents match the expected retry of the existing in-memory export. Canonical formatting, the complete manifest, freshness and every value passed against the previously installed fixture. Its input, expected-data digest and collector hashes were checked. Account A and B expectations rejected this file.

The sanitized receipt is `tests/subscriptions/evidence/A17-V4-BUILD299-TEST5-2026-12-12.json`. Cancellation, recovery and Save to Files are owner-reported; the returned file independently establishes preserved export integrity. It does not attest the cancellation gesture or physical temporary-file deletion. Test 6 below records the completed sign-out/relaunch sequence and independent server cleanup check. Direct physical cache inspection and the separate release gates remain pending.


## Test 6 — Sign out and relaunch

The owner reported **Test 6 passed** after instructions to tap X/Back, wait for an enabled Sign in button without an error, fully close Staging, reopen it and leave it at the test-account sign-in screen. A read-only query of **SOLAPATH Staging V2** at `2026-12-12T21:40:36.188Z` (3:40 p.m. Central) independently found all three synthetic users, **zero sessions and zero refresh-token rows**, both across the staging project and for each of A, B and C. No server-side cleanup mutation was needed or performed. The staging push inventory remains 1,007 disabled registrations and 1,009 deliveries. The observed provider last-sign-in times precede the corresponding A, B and C exports; they support the sequence but do not by themselves attest which app initiated a session. Production was not queried.

The sanitized receipt is `tests/subscriptions/evidence/A17-V4-BUILD299-TEST6-2026-12-12.json`. All six functional checks are now owner-reported PASS, with independent validation of five files and final server-session cleanup. This does not independently observe the gestures, inspect physical cache contents, or prove access-token expiration behavior. Direct physical-iPhone temporary-file cleanup after foreground/relaunch remains required for full device qualification. A-17 broader export scope and retention, A-03 expiration-specific attribution and Apple purchase readiness remain separate gates. No new build, workflow run, database write or production change was made to record these results.
