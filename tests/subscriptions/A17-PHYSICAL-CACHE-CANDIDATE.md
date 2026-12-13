# A-17 physical cache observation candidate

Build 299 has six owner-reported functional passes, five exactly matched saved files, and independently verified zero remaining staging sessions and refresh-token rows. It does not expose its private Cache directory, so those results cannot establish physical-iPhone cache disposal.

This candidate adds a signed-out staging screen that measures two controlled cleanup events using the native Filesystem plugin. The existing cleanup function, actual startup/foreground entry and dependency lockfile remain byte-identical to signed Build 296. The four export collectors remain byte-identical to genuine Run 19. Production entry points and export behavior are unchanged.

## What the device measures

1. **Resume:** prepare two harmless export-shaped files, independently read them back, verify separate Cache and Documents control files, then send the app to the Home Screen and return without closing it. The original application foreground hook performs cleanup. The observer requires the same WebView, a preceding inactive event, zero remaining root export files, and both unchanged controls.
2. **Relaunch:** prepare another pair of harmless files and verified controls, fully close Staging and reopen it. The original startup hook performs cleanup before rendering. The observer requires a different WebView instance, the persisted preparation record, zero remaining root export files, and both unchanged controls.

The observer never calls the cleanup function being measured. It polls only long enough to let the existing foreground hook finish. A lifecycle transition during preparation invalidates setup; an active event without a preceding inactive event invalidates the foreground attempt. Returning without closing during the relaunch case invalidates that attempt. A later restart cannot turn an invalid attempt into a pass. Unknown source/build identities, malformed or stale journals, incomplete setup, unexpected export files, lost controls, storage faults and incomplete observations do not produce an accepted report.

Test files contain only a fixed synthetic marker and a random run identifier. The screen reads no account-record payloads and makes no Auth or network requests. Sign-in is locked while a check is active. Reset/Finish removes only the known synthetic files after checking their contents. It refuses to overwrite pre-existing exports or changed control files. The report contains source/build identity, timestamps, file counts and preservation results, without account identifiers, credentials, exported records, filenames or paths. Temporary report files are removed after sharing/cancellation; an interrupted report is swept on the next diagnostic initialization.

## Candidate and verification

- Branch: `codex/a17-device-cache-check`.
- Source pinning checks require all four diagnostic modules in the reviewed build manifest.
- Local suite: 105 existing native/export checks plus 48 new controller/adapter/report checks and three English/Spanish UI checks; 156 distinct Node checks in total.
- Five Python packaging checks and TypeScript verification are required. Changed-source lint must have zero errors and warnings.
- The branch-scoped GitHub workflow compiles an unsigned simulator application and reruns the existing 14 real native filesystem/lifecycle cases. It has read-only repository permissions, no secrets, no hosted sign-ins, and no signing or upload step. Its Share callbacks remain simulated.
- Before installing the candidate or seeding files, the simulator must successfully launch and terminate the system Settings app. Two attempts at the preceding candidate timed out in `simctl launch` before any native case. The preflight distinguishes system-app launch readiness from candidate execution, and bounded command errors are retained. Existing operation timeouts and all 14 cleanup pass criteria are unchanged.
- The subsequent system-app probe also timed out before candidate installation. CI now creates a fresh disposable simulator from the same selected model/runtime instead of using the runner's preconfigured device. The new device identifier must differ from the template, and a selection receipt is retained with the run artifacts. This investigates simulator state; it does not change app behavior or treat the earlier failures as passes.
- The manual signing workflow includes the new checks and remains an internal IPA export only. No automatic signed build, Apple upload or TestFlight assignment is added.

The returned file checker is `node scripts/check-staging-cache-check-file.mjs <report.json> <reviewed-source-commit> <signed-build-number>`. It checks canonical bytes, exact schema, both ordered observations, source/build identity, time order and freshness, 2-to-0 file counts, preserved controls, and explicit evidence limits. A consistent report is not a cryptographic hardware attestation. Correlate it with the verified signed IPA and the owner's physical-iPhone observation; never infer physical execution from a simulator result or report shape alone. The preserved Cache control also helps distinguish targeted cleanup from a whole-cache purge, but does not prove the exclusive cause of each deletion.

## Owner sequence after delivery

Leave Staging signed out. Tap **Prepare resume check**, go to the Home Screen and return. After the resume pass, tap **Prepare restart check**, close Staging from the app switcher and reopen it. Tap **Save check report**, save it to Files and return that report, then tap **Finish check**. English and Spanish instructions are included.

At candidate preparation, installation and physical verification were pending. Build 305 has since been delivered to the owner, who reported both physical-iPhone checks passed and returned a matching diagnostic report. Current evidence and the subsequent owner-confirmed Finish check completion are recorded in `A17-PHYSICAL-CACHE-VERIFICATION.md`. A-03 expiration attribution, broader A-17 export coverage/retention and Apple purchase readiness remain separate requirements. The ordinary app and all Build 299 receipts retain their existing status.

API references checked against the installed Capacitor 8 declarations and the [v8 Filesystem documentation](https://capacitorjs.com/docs/v8/apis/filesystem) and [v8 App documentation](https://capacitorjs.com/docs/v8/apis/app) on December 12, 2026.
