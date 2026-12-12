# A-03 Run 15 evidence review — December 11, 2026 Central

**Disposition: BLOCKED.** Four of five required receipt cases passed. Every post-expiration probe executed. Auth and PostgREST independently reported JWT expiration; the Edge gateway rejected the bearer but did not establish an expiration-specific cause. Full A-03, A-14, Stage A and production release remain unqualified.

## Provenance and preserved evidence

- [Run 15](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768), live job 150380966470, attempt 1. Offline job passed; live job failed as required by the unmet Edge assertion.
- Reviewed source: [d3957cc5f48b6ea46d3323b2fdb3955794c692a0](https://github.com/rodriguezdiego326-max/the-way-app/commit/d3957cc5f48b6ea46d3323b2fdb3955794c692a0), integration branch `codex/ios-subscription-release-integration`.
- [Original GitHub artifact](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768/artifacts/16585982139), containing only `receipt.json`. The [preserved receipt](A03-EXPIRY-RUN15-48897827768.json) is byte-identical, SHA-256 `c5d0e5c2b02c6f0e63533e0d0efd3441999ff85a878a8eee704105ce82e37319`.
- The strict receipt checker returned `receipt_blocked`, exit 1. This is the expected disposition, not an offline test failure. A regression now preserves that result after diagnostic changes.
- [Independent observation record](A03-EXPIRY-RUN15-REVIEW.json) contains only fixed diagnostic classifications, bounded HTTP/expiry metadata, aggregate inventory and deployment metadata. No credentials, bearer, refresh token, raw provider bodies or private user information were saved.

## Results

| Check | HTTP | Evidence | Disposition |
| --- | --- | --- | --- |
| Genuine bearer before expiry, Auth | 200 | Server-verified identity control | PASS |
| Same bearer before expiry, subscription API | 200 | Disabled status and checkout false | PASS |
| Auth after expiry | 403 | `auth_jwt_expired` | PASS |
| Edge after expiry | 401 | Receipt `unclassified_denial`; independent gateway log `gateway_asymmetric_jwt_rejected` | BLOCKED for expiry attribution |
| PostgREST after expiry | 401 | `postgrest_jwt_expired` | PASS |

Provider logs carry the same expiration epoch 1797035203 for the accepted and rejected bearer requests. This corresponds to 2026-12-12T00:26:43Z, December 11 at 6:26:43 p.m. Central. The runner waited its full 65-second margin; its completed receipt is timestamped 2026-12-12T00:27:48.682Z. The source retains a single immutable Authorization header and never requests a token refresh. No raw bearer or bearer fingerprint was persisted; the log expiry value alone is not proof of token identity.

The observation window was 2026-12-11T23:26:40Z through 2026-12-12T00:28:10Z. It includes one token-issuance request, two successful Auth user checks, one successful subscription status request, one successful server-side active-session bridge, and the three expected post-expiration rejections. The extra Auth check and service bridge are the handler's normal internal checks, distinct from the runner's six allowlisted client requests. No additional token-endpoint request was observed. The runner has no route to Auth Admin, checkout, billing, Apple or production endpoints.

## Root cause and diagnostic correction

The original Run 12 Auth-403 assertion defect is resolved: the new runner recognized the explicit Auth expiry and continued independently to Edge and PostgREST. Run 15's remaining blocker is the gateway's general JWT rejection. Supabase's [documented `UNAUTHORIZED_ASYMMETRIC_JWT`](https://supabase.com/docs/guides/functions/error-codes) covers invalid ES256/RS256 tokens and does not uniquely identify expiration. Provider logs supplied that exact allowlisted gateway category; no expiration-specific gateway cause was found in the inspected diagnostic fields. The denial itself is verified. Its precise cause remains unverified.

The isolated diagnostic follow-up now retains fixed failure classifications for five documented general gateway codes, including `gateway_asymmetric_jwt_rejected`, from either the body or `sb-error-code` header. Unknown header values are discarded; contradictory evidence fails closed. The pass criteria, 65-second margin, immutable bearer, endpoint restrictions and independent execution remain intact. Run 15's receipt is unchanged and cannot be promoted to PASS by this patch. These changes have not been deployed or used in another workflow.

Offline validation of the diagnostic follow-up passed 51/51 expiry tests with zero failures, skips or cancellations. Four JavaScript syntax checks and `git diff --check` passed. The unchanged A-14 source-locked suite had already passed 12/12 tests in the preceding isolated commit. Application type checking had passed, and lint had zero errors with seven existing warnings; application source did not change in this follow-up. No additional live run, native build or physical-device test was performed.

## Post-run reconciliation

The deployed staging function remains ACTIVE version 1 with JWT verification enabled. Its 12 returned runtime files match the previously assembled staging package byte for byte. A read-only database inspection found one expected confirmed disposable Auth user and one session row, with zero MFA factors, administrators, household memberships, review requests, review-audit entries or eligibility grants. Billing release, purchase binding, feature enforcement and grace remain false. Access-token expiration does not remove the Auth account or its refresh-session record.

The earlier cleanup concerned the deleted staging project. For this run, the owner should review and manually remove only `solapath-qualification-v2-expiry-dec11@example.invalid` from V2 and `SOLAPATH_STAGING_EXPIRY_CONFIG` from GitHub when no longer needed. Cleanup is not independently verified. Do not delete the V2 project, accounts or secrets automatically.

## Next controlled milestone

Obtain an expiration-specific gateway diagnostic from Supabase for this existing request window, or a documented method for retaining that trusted diagnostic in a subsequent controlled run. The [prepared provider inquiry](A03-EDGE-DIAGNOSTIC-INQUIRY.md) is unsent. Do not disable gateway verification, reinterpret a generic rejection as expiry proof, or rerun the same test merely to obtain a green workflow. A retry requires a concrete diagnostic change and separate authorization; the one approved run has been consumed.

A-14 still requires genuine applicant/reviewer accounts, server-owned roles, real TOTP/AAL2 sessions and the hosted non-owner, AAL1, self-review and independent-check-false cases. The 12 passing source-locked PGlite tests provide offline authorization coverage only. Earlier session, ban, deletion and pairing receipts belong to the retired environment and require V2 requalification. Apple StoreKit and membership release remain separate unresolved gates.
