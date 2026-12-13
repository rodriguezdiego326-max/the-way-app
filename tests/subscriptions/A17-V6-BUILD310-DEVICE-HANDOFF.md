# Build 310 v6 phone qualification — completed

December 13, 2026 · Central time

**The bounded phone sequence below is now complete for SOLAPATH Staging 0.3.1 (310)**, signed from `255215cf770d0d21333559c685870fa0330ba5c8`. See the [completed qualification](A17-V6-BUILD310-DEVICE-QUALIFICATION.md) for exact file comparisons, owner observations, signed-build correlation and the final read-only server check. This table preserves the original acceptance criteria; it is not an outstanding installation request. Full A-17 and release readiness remain open.

## Evidence required

| Check | Expected result | Evidence needed |
| --- | --- | --- |
| Install and identity | SOLAPATH Staging shows version 0.3.1 (310); original SOLAPATH remains available | Owner's installation and app-identity confirmation |
| English account A export | 68 categories, 5,089 records; all independently expected fields and values | Original saved JSON for exact private comparison |
| Account B isolation | 68 categories, 68 records; A's prepared file cleared at account switch | Original B JSON plus owner's UI observation |
| Spanish account C export | 68 categories, 69 records; B's prepared file cleared; Spanish labels | Original C JSON plus owner's language and UI observation |
| Share cancellation and retry | English and Spanish cancellation clears temporary export state; retry saves a readable file | Owner's observations and saved retry files |
| Resume cleanup | Prepare resume check, leave for Home Screen, return; synthetic temporary files removed and unrelated controls retained | Source-bound diagnostic report and owner's observed transition |
| Restart cleanup | Prepare restart check, fully close Staging, reopen; new WebView, synthetic files removed and controls retained | Source-bound diagnostic report and owner's observed restart |
| Finish and server state | Finish check signs out; fixture/schema fingerprints unchanged; zero sessions and refresh-token rows | Owner's final confirmation plus fresh read-only server verifier |

Counts come from hosted Run 114, with the six community categories included. Reconstruct independent expectations from the retained v6 installation packet before reading phone exports; do not infer correctness from counts alone. Compare exact serialization, schema, permitted field/value projections, identities and cross-account exclusions. Retain raw exports privately; publish sanitized hashes and comparison outcomes only.

The cache report must match the signed Build 310 source, package and final delivery receipt. Existing simulator results and Build 308 phone results are supporting history, not a v6 device pass. Never relabel simulator share callbacks as physical share-sheet checks. The diagnostic measures controlled synthetic file cleanup; it does not prove all audio/provider/backup disposal or hardware attestation.

This sequence does not approve retention periods or establish public-release readiness. The other 69 subject-response candidates, former-household invitation history, four contributor cases, six storage/provider scopes, 15 retention decisions, A-03 expiration attribution, genuine StoreKit purchase/restore/lifecycle testing, recovery proof and product/rights/privacy decisions remain open.
