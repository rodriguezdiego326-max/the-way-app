# Build 312 v7 phone qualification — completed

December 13, 2026 · Central time

The sequence below is complete; see [qualification](A17-V7-BUILD312-DEVICE-QUALIFICATION.md). The table preserves acceptance criteria.

Original instruction: install **SOLAPATH Staging 0.3.1 (312)** from the existing owner TestFlight group. It is signed from `8a850ce83c7bde010fb92a16fc297e8fda48d100`. The [verified delivery](../../docs/staging-build312-owner-delivery.md) records its package and Apple identity. Build 310 remains the last completed phone baseline; simulator and earlier-build results do not establish a Build 312 device pass.

| Check | Expected result | Evidence needed |
| --- | --- | --- |
| Install and identity | SOLAPATH Staging version 0.3.1 (312); original SOLAPATH remains available | Owner's installation and identity confirmation |
| English A export | 69 categories, 6,100 records; 1,011 restricted invitation records | Original saved JSON for exact private comparison |
| Account B isolation | 69 categories, 71 records; three restricted invitation records; A's prepared export cleared | Original B JSON and owner's switch observation |
| Spanish C export | 69 categories, 74 records; five restricted invitation records; B's export cleared; Spanish labels | Original C JSON and owner's language/switch observations |
| Share cancellation/retry | English and Spanish cancellation clear temporary export state; retry saves a readable file | Owner observations and retry files |
| Resume cleanup | Prepare resume check, leave for Home Screen, return; temporary files removed and unrelated controls retained | Source-bound diagnostic report and observed transition |
| Restart cleanup | Prepare restart check, fully close Staging, reopen; new WebView, temporary files removed and controls retained | Source-bound diagnostic report and observed restart |
| Finish and server state | Finish signs out; retained fixture/schema fingerprints unchanged; zero sessions and refresh-token rows | Owner confirmation and a fresh read-only server verification |

Expectations were reconstructed from the retained v7 installation packet before reading phone exports. Compare exact serialization, schema, permitted fields/values, identity and cross-account exclusions with `scripts/check-staging-former-household-export-file.mjs`. Counts alone do not establish correctness. Keep raw files private and publish only sanitized hashes and outcomes.

The new `former_household_invitation_history` contains only the requester's stored participant role and own issuance/acceptance timestamps. It excludes invitation codes, row/household identifiers, names, peer actions and revocation/expiry details. Its scope is retained own actions outside the current household, not complete former membership history.

Bind cache diagnostics to the signed Build 312 source, package and delivery receipt. The controlled synthetic cache checks do not prove all provider/audio/backup disposal or hardware attestation. This sequence makes no retention-period decision and does not establish full A-17 or public-release readiness.
