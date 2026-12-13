# V7 staging integration and native qualification handoff

**Completed:** [Native Run 13 and independent qualification](../../A17-V7-NATIVE-QUALIFICATION.md) passed at candidate `8a850ce83c7bde010fb92a16fc297e8fda48d100`. The description below records the prepared integration and test design; the linked qualification provides the final results and signed-build handoff.

The isolated staging entry now selects `exportAccountDataWithFormerHousehold` and explains the additional own-action scope in English and Spanish. The ordinary production entry is unchanged. The device transport permits only the new zero-argument public RPC, requires a verified bearer, and checks its account, membership scope, envelope and counts before the hosted-qualified collector checks every row and completes the 69-category / 520-field file.

All seven collector modules are byte-identical to [Run 115's qualified source](https://github.com/rodriguezdiego326-max/the-way-app/commit/6a09c2dd9becdd1d77fd4ce2f2f25e2e2b89f54d). Delivery, lifecycle cleanup, Privacy Center, native initialization and the dependency lock are also unchanged. The packaging guard requires that exact qualified source for the collector and toolchain inputs, retains the signed cleanup baseline, and separately binds all integration inputs to the new reviewed candidate commit.

## Local validation

- All **1,012 release tests** pass across 56 files; no failures, cancellations or skips.
- The **106 focused integration checks** pass. They cover actual SDK transport, every restricted history role, malformed/foreign/peer fields, incomplete responses, expiration, sign-out, the source/package guards, both language flows, the actual staging entry's v7 selection, account-switch invalidation and the offline cache harness. These overlap with the release suite and must not be added.
- Typecheck, repository lint, language contract, 134 Scripture assets, Python native guards and the application web build pass. Seven existing lint warnings and existing web import/chunk warnings remain.
- The first focused attempt found that the generic local fixture returned extra membership fields despite an explicit four-column select. The fixture now models the real API projection; the qualified collector's strict validation was not weakened. The corrected suite passes.

## Native workflow

Pushing this reviewed candidate on `codex/a17-former-household-export-v7` triggers the existing isolated native-cache workflow. It has read-only repository access, no credentials or hosted sign-ins, a fresh disposable iPhone simulator and an unsigned staging target. The actual v7 staging bundle is compiled and checked before the filesystem harness runs.

The synthetic payload is produced through the actual SDK, device transport and v7 collector and contains 1,005 rows in each of five collections: former-household invitations, community circles, billing daily usage, push registrations and push deliveries. The native harness uses the real Capacitor filesystem plugin and simulated Share callbacks. It covers 14 lifecycle/fault cases, preserves unrelated files and user copies, and verifies the complete payload bytes before callbacks and after saving. Harness inputs, payload, assets, application resources and source commit are recorded in the native receipt.

The receipt must be independently downloaded and checked against the exact source, rebuilt synthetic payload, harness assets and application assets before claiming native qualification. Build 310 remains the installed v6 phone baseline. A simulator pass does not establish real Share-sheet behavior or physical-device cache qualification.

The signed IPA workflow is prepared for this v7 branch and remains manual with no automatic Apple upload or distribution. After native qualification, a new signed staging package and bounded owner-device checks are the next gate. No new hosted fixture, session, retention rule, production setting or subscription behavior is required for this integration milestone.
