## Live staging audio · iOS simulator passed

[GitHub run 49192659052](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49192659052) passed all nine checks at fc24377 on December 13, 2026 Central time. An unsigned iPhone 16e simulator running iOS 26.2 used recorder code from 6377c12 with a staging-only test transport. The downloaded 3,995-byte generated audio part matched the native SHA-256. Cancellation of a second upload settled after a positive progress callback. The original survived and the local parts were removed. Cancellation alone cannot establish how many bytes reached storage.

The synthetic accounts could not list each other's parts. Account B could not close A's job. After A closed its fixture, staging denied an overwrite and a fresh insert. A's folder stayed empty after ten seconds while B retained write access. Both accounts signed out. The first run stopped on a restricted column. The corrected test relied on the existing job-specific policy and kept that column restricted. The test used a fixture-specific close operation. All 41 focused offline tests passed separately.

At 7:45 p.m. Central, migration 20261214014459 had removed the temporary policies, delete grant, helper and jobs. The private audio bucket returned to 1,024 bytes. Zero objects, sessions or refresh tokens remained. The existing transcript checksum was unchanged. No production access or TestFlight upload occurred.

**Next milestone** — repeat the live storage check on a physical iPhone with an owner-only staging build. Build 316 covered offline behavior on the device. Live microphone capture, transcription and the production job closure path remain outside this result.

```json
{
  "kind": "ios_simulator_staging_storage",
  "commit": "fc24377520bcb4be02cee5a7c254b66c25896bb1",
  "physicalDevice": false,
  "passed": true,
  "cases": [
    "ios_file_upload",
    "positive_progress_cancel_settled",
    "local_parts_removed_original_intact",
    "stored_bytes_match_native_part",
    "peer_isolation",
    "own_close",
    "late_overwrite_denied",
    "late_insert_denied",
    "delayed_empty_peer_active"
  ],
  "signedOut": 2,
  "nativeCancellationTested": true,
  "productionAccessed": false,
  "bytes": 3995
}
```
