# Offline security and receipt-verifier milestone — December 11, 2026 Central

**Completed locally: receipt-verifier hardening and 638 distinct automated test
cases (627 Node, 11 Python), with zero failures or skips.** A-03 remains BLOCKED;
A-14 retains its separately verified PASS for the defined role/MFA scenario.
Full current-V2 Stage A and production membership release remain blocked.

Base commit: `abbff1f83fc5e6050d4dbf03d84c822832564acb` on
`codex/staging-v2-security`. The companion
[machine-readable record](OFFLINE-SECURITY-2026-12-11.json) binds this validation
to SHA-256 digests of all seven changed code/test files, lists every executed
test file and command, and records the independent checks and limitations.
Use this document's containing commit for the final GitHub revision; no commit
identifier is invented before synchronization.

## Finding and correction

The previous A-14 receipt CLI accepted a file with an earlier duplicate
`sourceCommit` field. Before the correction, the reproduced mutation exited 0
and reported passing client boundaries because `JSON.parse` discarded the
earlier field. No private canary appeared in its output. This was an evidence
input ambiguity, not an observed authentication bypass or a defect in the
preserved Run 16 receipt.

The A-14 checker now requires canonical pretty-printed JSON with its terminal
newline, so duplicate keys, escaped aliases, hidden overwritten failures,
trailing input, BOMs and alternate serialization fail. Its object validator
also requires positive string run IDs, string commit SHAs, canonical UTC
timestamps and the fixed case order. It still cannot qualify independent
inventory or cleanup by itself.

Both receipt CLIs use a shared reader that checks a regular file before and
after opening, verifies descriptor identity and size, bounds reads by bytes,
rejects final-component symlinks and nonregular files, and decodes UTF-8
strictly. Nonblocking/no-follow flags are used where supported. Invalid input
produces only fixed diagnostic labels; paths and provider payloads are not
echoed. The expiry checker also rejects surplus arguments. These consistency
checks do not authenticate GitHub artifact provenance or prevent an operator
from fabricating an otherwise consistent receipt; independent origin review
remains mandatory.

Changes are limited to:

- `scripts/read-staging-receipt.mjs`: shared bounded local reader.
- `scripts/check-staging-a14-receipt.mjs`: strict raw receipt validation and safe CLI import.
- `scripts/check-staging-expiry-receipt.mjs`: shared reader and exact argument count.
- `scripts/run-staging-a14-ci.mjs`: receipt validation only; live request behavior unchanged.
- `scripts/test-staging-receipt-files.mjs`: 45 receipt/file-input regressions.
- `tests/subscriptions/offline-network-guard.mjs`: optional in-process network guard.
- `scripts/test-offline-network-guard.mjs`: six guard controls.
- This evidence pair and the three linked release/setup documents.

## Executed validation

| Check | Actual result | Scope |
| --- | --- | --- |
| Broad regression, 48 files | 505/505 PASS; zero failed, skipped, cancelled or TODO | Subscription policies, in-memory SQL/RLS, deletion, ownership, release locks, genuine-Auth runner mocks, A-03/A-14, cleanup and staging assembly |
| Supplemental regression, eight additional files | 122/122 PASS; zero failed, skipped, cancelled or TODO | Original expiry classifier, Apple adapter/notification mocks, membership access/UI, release locks and bootstrap containment guards |
| Python staging iOS checks | 11/11 PASS | Static configuration only; no signing, simulator, device or distribution |
| Application TypeScript | Exit 0 | `tsconfig.app.json`, no emission |
| Isolated subscription-policy TypeScript | Exit 0 | All 13 files listed in the existing entitlement workflow, strict mode |
| Changed JavaScript syntax | 7/7 PASS | `node --check` |
| Changed JavaScript lint | Zero errors, zero warnings | ESLint recommended with Node globals |
| Repository lint | Exit 0; zero errors, seven existing warnings | Warnings in untouched React component/hook files; not represented as warning-free |
| Patch whitespace | PASS | `git diff --check` |

The initial 133-test focused run and six guard tests also passed. They are
subsets of the broad run and are **not counted again** in the 638 total.
All runs used locally cached Node 22.24.0 and existing dependencies; no package
or lockfile was changed. Raw local log hashes are in the JSON record. That
record contains counts, fixed metadata and test paths, not provider response
bodies or credential values.

The broad and supplemental Node runs preloaded the network guard. It rejects
real Node fetch, socket, TLS, DNS and UDP operations while allowing injected
mock transports. Its five negative controls intentionally test rejection and
the sixth checks a local mock response. Other suites made no observed blocked
network attempts. This JavaScript guard is **not an OS network sandbox** and
does not cover deliberately bypassing it or arbitrary external executables.
`unshare -n` was unavailable with `Operation not permitted`; that limitation
was recorded rather than bypassed. Deno and a native iOS toolchain were
unavailable, so their native checks were not claimed as passes. No contained
Docker/Supabase runtime, physical-device test or hosted lifecycle test was run.

Offline coverage includes explicit expiration-related Auth 401/403, generic
denials, invalid signatures, missing sessions, banned users, unexpected
success, malformed responses, network failures, clock boundaries, independent
layer collection, sanitized failures, fixed staging endpoints, no token refresh
and default-disabled checkout. Apple and membership tests use mocks, local
fixtures or static source checks. No actual Apple request, checkout, privileged
hosted request or production endpoint was invoked by these tests.

## Preserved live evidence and provider next step

The original [Run 15 receipt](A03-EXPIRY-RUN15-48897827768.json) remains unchanged:
SHA-256 `c5d0e5c2b02c6f0e63533e0d0efd3441999ff85a878a8eee704105ce82e37319`.
The corrected verifier still rejects it. Auth 403 and PostgREST 401 explicitly
proved expiration, but Edge 401 `UNAUTHORIZED_ASYMMETRIC_JWT` is a general
rejection and is insufficient proof of expiry. The original bearer was retained
unmodified and checked beyond its 65-second expiry margin; no inference from
the other two layers changes the Edge result.

The original [Run 16 receipt](STAGING-A14-RUN-48916192693/receipt.json) also remains
unchanged: SHA-256 `ca2a29b2ecc4ef3538e418a9451a9888f6f229093f5aa1bfeae92d46b8cb4451`.
The new checker accepts its 30 client boundaries while continuing to return
`fullA14Qualified=false`, `independentInventoryRequired=true` and
`cleanupVerified=false`. The separate [A-14 closure](A14-CLOSURE-2026-12-11.md)
provides the previously verified inventory and final cleanup; this offline
milestone neither reruns that live test nor edits its original receipt.

Supabase **SU-592932** was rechecked during this milestone. Only its automatic
acknowledgment was available; no expiration-specific Edge diagnostic had
arrived. The [existing inquiry](A03-EDGE-DIAGNOSTIC-INQUIRY.md) and
[Run 15 review](A03-EXPIRY-RUN15-REVIEW.md) already identify staging project
`axlfbhiedcrefyffmfvs`, run `48897827768`, and the provider log window
`2026-12-11T23:26:40Z` through `2026-12-12T00:28:10Z`.

The next actionable A-03 milestone is to assess Supabase's response against
that exact project/run/window. A supported diagnostic must explicitly identify
expiry and be tied to the recorded Edge rejection; generic algorithm/signature
rejection remains blocked. If a new observation is required, first implement
and offline-test a narrow allowlist for the documented provider fields, retain
gateway JWT verification and all staging/checkout safeguards, then present the
exact source revision and purpose for a separately authorized run. Never
rerun the same inconclusive probe merely to obtain a green workflow, refresh
or alter its bearer, or rewrite the old receipt as passing. No new run,
credential creation or support message was sent during this milestone.

Apple StoreKit resolution, genuine sandbox purchase/lifecycle evidence and
the remaining current-V2 Stage A scenarios stay open. These offline results
prepare membership release work but do not authorize a release or replace
provider/device qualification. The retired staging environment's 7/37 count
is not transferred to V2.

## Synchronization safety

The current isolated, integration and main revisions were fetched and their
19, 19 and 11 workflow definitions inspected. All push branches were explicit
and excluded `codex/staging-v2-security`. Only push, pull-request and manual
dispatch triggers were present; no open pull request used this branch.
Workflow definitions, application/runtime code, migrations, pricing, production
configuration, dependencies and original receipts are unchanged. Only the
isolated branch is eligible for this synchronization; no merge, PR, workflow
dispatch, deployment, secret deletion or account deletion is part of it.

Integration remains at `f62f596f3a9a198309e7d545ea69c907ec4cebc7`; main remains at
`9ea0da0aef120d82c5c5bc82d32981506206c7f3`. Remote tree equality and zero workflow
runs for the final synchronized commit must be checked after updating the ref.
