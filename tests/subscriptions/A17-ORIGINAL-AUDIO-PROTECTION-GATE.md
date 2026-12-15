# Original-audio export: native protection gate

December 14, 2026, Central. Diagnostic investigation complete; native qualification remains **BLOCKED**.

The exact diagnostic source is `7848eecae3c0ee3af00fdc39608eba286cf8fac1`, tree `652eaaae582913c2e2c4388d4b0bb13ecaaf251d`, on `codex/a17-durable-recovery`. Its shipping code equals `04099ba930c1328e468a86deb7fde67bd87a2d6f`. This document lives on a separate evidence branch; that branch's older application tree is not the qualified candidate.

## Observed result

[Native run 49445863220](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49445863220), job 152206749272, attempt 1, failed on Xcode 26.3 / iOS 26.2 simulator. The authenticated receipt is:

`Original audio export unavailable [NSCocoaErrorDomain:513;root-verify;missing]`

The protection setter and attribute read completed without throwing, but the required `protectionKey` was absent on the export directory. The shipping verification consequently refused the operation before backup exclusion and before creating an audio copy. No restart marker was written and zero screen cases completed. All 17 shipping module hashes and six transformed native source hashes independently match the exact source. Artifact 16836511653 has SHA-256 `84ab812eacee7c7c79e9956d40b49fc0348d7633cd35c07a73d09f327d0ad223`.

This isolates the observed failure. It does **not** establish a physical-device defect, actual encryption/lock enforcement, or the earlier typed-versus-string hypothesis. The prior raw-value adjustment alone did not resolve the failure. Keep both earlier failure receipts and do not present their sibling successes as native protection qualification.

## Verified successes and limits

Exact diagnostic source [offline CI 49445863221](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49445863221), job 152206749853: 1,231 tests passed, zero failed; 18-scenario rehearsal, two generated 390-second recordings, eleven archive-verifier tests, typecheck, language, 134 Scripture assets and web build passed. Audit reports zero vulnerabilities; lint has zero errors and seven existing warnings.

Unchanged shipping source 04099ba9 also passed [native copy/cleanup 49444656448](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49444656448): 200 upload cancellation races, actual original-audio copy/isolation, cache cleanup/error propagation, exact String/NSString and weak-value rejection tests, and unsigned plugin compilation for both simulator architectures. The native macOS tests do not execute the `os(iOS)` protection block. Sixteen actual Chromium checks passed, with real IndexedDB and downloads; auth is synthetic and OS sharing is not exercised.

Complete receipts, manifests, log hashes, browser results and prior failure links are preserved in [A17-AUDIO-PROTECTION-DIAGNOSTIC-2026-12-14.json](evidence/A17-AUDIO-PROTECTION-DIAGNOSTIC-2026-12-14.json).

## Next bounded qualification

Do not blindly rerun the same simulator gate, skip its checks, fabricate a protection value, use a weaker class, or mark this source ready for signing. Keep the existing protection and backup checks. A reviewed hardware-capable qualification must verify both directory and copy protection, backup exclusion, original/copy byte identity, cleanup, interrupted-export recovery and actual OS sharing. Locked-device enforcement needs physical evidence; a raw attribute alone does not prove it. A simulator-only fallback must never satisfy the signing gate.

Keep independent account-erasure source `b56f996f4dcdcba1f4217a4e1068004f8a9237af` and active-capture recovery source `486e63bad33dd9d3d2b774f401d7328f91e301ca` separate until a reviewed integration. Neither inherits a protection PASS from this diagnostic.

Build **341** remains the installed physical-screen baseline. Number 339 in this unsigned simulator receipt is a placeholder, not an installable build. This continuation made no provider calls, live staging window, backend/production change, signing request, Apple upload, audience change or purchase. The $1 total provider cap remains; the previous $0.117 estimate is not billing verification.
