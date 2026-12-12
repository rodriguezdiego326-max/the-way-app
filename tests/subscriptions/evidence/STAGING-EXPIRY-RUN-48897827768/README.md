# SOLAPATH Staging V2 expiry Run #15 — independent review

**BLOCKED: four of five assertions passed.** The original Edge assertion did not establish an explicit expiration reason. This is not evidence that Edge accepted an expired token: its observed response was HTTP 401. Full A-03, A-14, Stage A and Apple lifecycle qualification remain false.

[Run #15](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768), attempt 1, used source `d3957cc5f48b6ea46d3323b2fdb3955794c692a0` against Staging V2 `axlfbhiedcrefyffmfvs`. The genuine Auth job completed at approximately **6:27 p.m. Central on December 11, 2026** (`2026-12-12T00:27:48Z`) and failed its qualification assertion. Its offline guard job and artifact upload succeeded. No additional workflow was started during this review.

| Check | Verified result |
| --- | --- |
| Real Auth identity before expiry | PASS, HTTP 200 |
| Disabled staging status before expiry | PASS, HTTP 200 |
| Auth after expiry | PASS, HTTP 403, explicit `bad_jwt` expiration classification |
| Edge after expiry | BLOCKED, HTTP 401, receipt reason `unclassified_denial`; provider header `UNAUTHORIZED_ASYMMETRIC_JWT` |
| PostgREST after expiry | PASS, HTTP 401, explicit expiration classification |

## Original evidence and provenance

- [Original receipt](receipt.json), preserved byte-for-byte: SHA-256 `c5d0e5c2b02c6f0e63533e0d0efd3441999ff85a878a8eee704105ce82e37319`.
- GitHub artifact `16585982139`, `staging-real-expired-bearer-48897827768-1`, 701 bytes, containing only `receipt.json`. Downloaded ZIP SHA-256 `d161629072322da34db26fe4ac849428c1aeda3fa540c72bca48b1a99bc1562e` matched GitHub's artifact digest and upload log. GitHub reports artifact expiry at `2026-12-19T00:27:48Z`.
- Running the offline receipt checker on the original file produced `receipt_blocked`, exit 1. The original blocked status and flags were not edited.
- [Independent review data](review.json) records the source/run, narrow sanitized provider log projections, function readback, database counts and offline diagnostic validation.

## Exact blocking condition

The runner accepted only an explicit Edge expiration classification: `JWT_EXPIRED` or the allowlisted Auth token-expired response. The actual gateway rejection used `UNAUTHORIZED_ASYMMETRIC_JWT`, so the strict classifier returned `unclassified_denial` and the job stopped qualification with `edge_gateway_or_handler_rejects_expired_issued_bearer_failed`.

[Supabase documents](https://supabase.com/docs/guides/functions/error-codes) that this code covers invalid asymmetric tokens and lists expiration as one possible cause. Its [public gateway implementation](https://github.com/supabase/supabase/blob/master/docker/volumes/functions/main/index.ts) uses a common code for asymmetric verification failures. That implementation is supporting upstream context, not proof of the exact hosted gateway build. The code alone does not distinguish expiration from other JWT failures.

Provider logs corroborate a successful Edge request at `2026-12-11T23:26:44.747Z` and a 401 at `2026-12-12T00:27:48.557Z`. Both carry the same issued-at and expiration times; the later request occurred **65.557 seconds after expiration**. Auth and PostgREST independently denied expiration in the same window. This supports expired-bearer rejection, but does not change the original run's stricter explicit-reason result. Matching timestamp claims are not a token fingerprint; the unmodified-token property comes from the reviewed runner source.

## Diagnostic improvement and validation

The runner now retains only five fixed, documented `sb-error-code` classifications on blocked Edge receipts. It does not persist arbitrary headers, raw provider text, JWTs, passwords, account identifiers or session identifiers. The classification is diagnostic only: it cannot turn a generic denial into a pass. The schema-2 successful receipt format and its strict checker are unchanged.

`npx --yes --package=node@22 node --test scripts/test-staging-expired-token-ci.mjs` passed **42/42 offline tests** on Node 22.24.0. Coverage includes the observed asymmetric gateway denial, continued collection of all three layers, forbidden endpoints and privileged keys, unchanged bearer use, clock boundaries, false-success rejection, secret redaction and exact receipt consistency. These mock tests do not qualify hosted Auth. `git diff --check` passed.

The deployed `subscription-staging-api` remains version 1, ACTIVE, with `verify_jwt=true`. All 12 returned runtime/configuration files matched deterministic assembly; the provider did not return two input-only files, for which no deployed-byte comparison is claimed. No hosted code or database policy was changed. All four effective runtime billing flags and the three database billing controls remain false.

## Cleanup and remaining work

At `2026-12-12T00:28:52.834075Z`, Staging V2 still contained one disposable Auth user, identity, session and refresh token. Following the owner's explicit cleanup approval, the exact disposable user was removed through Supabase Authentication Users. The dashboard confirmed deletion. Independent SQL at `2026-12-12T00:46:06.925859Z` verified zero users, identities, sessions, refresh tokens, MFA factors, profiles, App Owner rows and inspected billing/family ledger rows. A separate read at `2026-12-12T00:46:15.300172Z` verified billing release, purchase binding, feature enforcement and grace controls false, with zero eligibility and review-audit rows. The staging project itself remains intact.

Temporary repository secret `SOLAPATH_STAGING_EXPIRY_CONFIG` is **removed and verified absent** from the authenticated repository secrets list after GitHub Mobile identity confirmation. The four unrelated repository secrets remain listed. No secret value was viewed or needed.

**Cleanup is complete.** Final independent database inspection at `2026-12-12T00:59:41.949545Z` again found zero Auth users, identities, sessions, refresh tokens, MFA factors, profiles, App Owner rows, and all inspected billing/family/review fixture rows. Billing release, purchase binding, feature enforcement and grace controls remained false. The original run receipt remains unchanged; subsequent cleanup is recorded separately in [review.json](review.json). Cleanup does not change the blocked expiry assertion or qualify the complete A-03/A-14 scenarios.

Do not repeat the current live test unchanged: the same generic gateway response would leave it blocked again. Any future attempt needs a reviewed, independently supported Edge evidence method and separate workflow authorization. Keep gateway JWT verification enabled. A case-level result cannot close the full A-03/A-14 matrix, and historical passes from the deleted staging project do not transfer to V2. Production checkout, real purchases and production entitlement changes remain outside this work.
