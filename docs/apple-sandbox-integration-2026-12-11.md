# Apple sandbox correction integration — December 11, 2026

The verified sandbox notification receiver and owner transaction verifier corrections are integrated on `codex/ios-apple-sandbox-verifier-integration` for review against the current release integration code. Local validation passed: **230 regression tests and 13 persistence tests**, with zero failures, skips, or cancellations. The full application, isolated policy, persistence helpers, and both Deno entrypoints also passed typechecking.

## Source and scope

- Integration base: `d3957cc5f48b6ea46d3323b2fdb3955794c692a0`, branch `codex/ios-subscription-release-integration`.
- Verified Apple correction source: `5c511bc8538aae6f907e44d5635790cfbdae143b`, branch `codex/ios-sandbox-transaction-verifier`.
- The branches diverged. A three-way application of the Apple-only changes preserved the newer staging, account deletion, and security infrastructure. No merge conflicts occurred.
- Every file under `tests/subscriptions/hosted-sandbox/` and `supabase/functions/apple-subscription-sandbox/` is identical to the verified correction source.
- Existing workflow checks remain in place. Added coverage includes the cryptographic compatibility tests, owner authorization tests, client sandbox checks, durable persistence tests, and the owner Deno entrypoint.
- The Codemagic notification diagnostic runs an explicit list of relevant offline security tests. It retains its existing branch restriction, credential stripping for offline tests, and single TEST request behavior.
- This review branch does not match any repository push workflow trigger, and the pull request target does not match the existing `pull_request` trigger. No workflow dispatch, deployment, Apple TEST request, purchase, or database mutation was performed for this integration.

## Validation performed on this integration

| Check | Result |
| --- | --- |
| Locked dependency install | `npm ci --ignore-scripts --no-audit --no-fund` completed |
| Existing offline entitlement workflow list plus Apple compatibility, owner verifier, client, API probe, and notification delivery tests | 230 passed; 0 failed; 0 skipped; concurrency limited to 2 |
| Durable persistence helper and actual Supabase client binding tests | 13 passed; 0 failed; 0 skipped |
| Full application TypeScript | `npm run typecheck` passed |
| Isolated policy TypeScript | Exact command from `subscription-entitlement-policy.yml` passed |
| Persistence TypeScript | `npx tsc -p scripts/stage1/tsconfig.stage1.json` passed |
| Hosted notification and owner verifier Deno entrypoints | `npx --yes deno@2.9.9 check tests/subscriptions/hosted-sandbox/index.ts supabase/functions/apple-subscription-sandbox/index.ts` passed |
| Workflow configuration | All repository GitHub workflow YAML and Codemagic YAML parsed successfully |
| Port parity | Both sandbox runtime directories match the verified source commit exactly |
| Whitespace and conflict markers | `git diff --check` passed; no unmerged paths |

Regression tests cover forged signatures, certificate trust and markers, certificate dates, environment and application identity, OCSP failure handling, bounded and sanitized diagnostic logs, unauthorized callers, wrong account and product, duplicate/conflicting receipts, restricted database access, and durable acknowledgement before transaction finishing. Cryptographic fixtures are synthetic, with OCSP transport mocked only in the offline fixture tests. Owner handler tests mock authentication, verifier, and RPC dependencies; separate cryptographic and database suites exercise their respective implementations. These tests do not establish a successful device purchase.

Reproduce the regression command by taking the test list in the workflow's `Verify offline entitlement decisions` step, adding `--test-concurrency=2`, and appending `scripts/test-probe-apple-sandbox-api.mjs scripts/test-apple-sandbox-notification-delivery.test.mjs`. Run persistence with `node --experimental-strip-types --test scripts/stage1/*.mts`. The checked environment used Node 24.24.0, npm 11.21.3, and OpenSSL 3.5.10. GitHub's Node 22 runner was not executed for this review branch.

## Preserved security boundaries

Apple's signature, certificate chain, pinned trust root, certificate dates, online OCSP, bundle identity, and Sandbox verification remain enabled. The scoped runtime compatibility modules are unchanged from the successful deployment. The owner endpoint retains its authenticated active `APP_OWNER` gate; samples always return `grantsAccess: false`. Transaction finishing remains conditional on durable `stored` or `already_stored` persistence. Database schema, RLS, grants, policies, production checkout flags, and production entitlements are unchanged by this integration.

## Prior hosted evidence and remaining blocker

The prior live notification milestone remains the supporting hosted evidence; it was not rerun here:

- Apple reported `SUCCESS` on December 11 at 20:23:43 UTC.
- Supabase recorded a matching verified TEST receipt and HTTP 200 at 20:23:39 UTC.
- Correlation hash: `e340b5bf4321a3c3f3d22f2072c6a1e2dc460a4a882dcd2cc8993e55334b3c59`.
- See [notification correction evidence](apple-sandbox-notification-correction-2026-12-11.md) and [owner verifier deployment and device evidence](apple-sandbox-transaction-verifier-2026-12-11.md).

A fresh read of [FB25926960](https://feedbackassistant.apple.com/feedback/25926960) during this integration showed **Resolution: Open**, the December 11, 4:38 p.m. Central follow-up, and no subsequent Apple reply. No additional message was sent. The device StoreKit errors 14 and 21 and the absence of a verified sandbox purchase remain unresolved; their internal meanings have not been established. No purchase success or production release readiness is claimed.

The integration is ready as a draft pull request. Merging into the active integration branch and any further live purchase validation remain outside this completed review-branch milestone.
