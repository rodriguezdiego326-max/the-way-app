# Communication preference hosted qualification

## Preference staging qualification — complete

December 13, 2026, 6:45 a.m. Central. The preference candidate is installed and independently verified in SOLAPATH Staging V2 only. [Run #117](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49111127722), attempt 1 at source 37b83bf271b4eaf86a038386147cc1ce7d2c4477, passed both jobs: 14 offline test groups and 16 genuine authenticated client checks. The downloaded sanitized receipt was verified against the artifact SHA-256 and exact source/run identity.

Checks cover anonymous denial, A/B/C issued-and-accepted identities, exact account-only exports, foreign-argument rejection, local sign-out and denial of the same revoked bearer. Explicit false preferences survive; C exports an empty list. Independent postcheck at 2026-12-13T12:45:38.420509Z passed: zero Auth sessions/refresh-token rows, exact four synthetic preference rows, expected schema/grants/function bodies, and unchanged retained state for 56 tables and 51 functions.

Run #116 passed its 16 client checks but failed receipt retention because the workflow upload path differed from the runner output directory. The path was corrected; fresh independent verification preceded Run #117. No failed run is labeled workflow success. The original client receipt remains unmodified with postcheck-pending status; hosted-qualification.json records the separate successful postcheck.

This qualifies the standalone staging RPC only. It does not establish full export collector, signed-package, phone, production communication-worker or consent-trigger coverage. Build 312 is unchanged; the live project was not modified. The preparation manifest and older sections below are historical, not the current installation status. Full A-17 and release readiness remain open.

Next: integrate this verified projection into the bounded export collector and app export format, then qualify the combined export before a new staging build/device sequence.

