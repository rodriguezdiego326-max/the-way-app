# A-14 first live stage: prepared, not executed

Reviewed execution source: `ac2fbe3884236d5160e7f8716acd71cc91d4e035`, branch `codex/ios-subscription-release-integration`.

The next bounded execution is the existing ordinary-account Auth/MFA job in `.github/workflows/ios-build220-validation.yml`, with only `run_staging_auth=true`. Both `reset_staging_auth_sessions` and `run_staging_session_boundaries` must remain false. Other offline validation jobs in that workflow may run. The reviewed source must be checked again immediately before dispatch. No workflow was dispatched during this preparation; the prior one-run expiry authorization has been consumed.

## Verified preparation

On Node 22.24.0, the following completed with **50 passed, zero failed, skipped, or cancelled**:

```sh
npx --offline --package=node@22 node --test --test-reporter=spec scripts/test-subscription-staging-auth.mjs scripts/test-subscription-staging-auth-ci.mjs
```

These are offline tests, including mocked SDK responses, not successful live sign-in or MFA evidence.

Reviewed SHA-256 digests:

| File | SHA-256 |
| --- | --- |
| `scripts/verify-subscription-staging-auth.mjs` | `abb89628a5d419499da3a1e4dab63942458433c8594b3403a3585a9447f8c3ee` |
| `scripts/run-subscription-staging-auth-ci.mjs` | `c2525f7f13fabab455bf5f398e3b3aa28fbe9446dcf6b7c1926431f494afed24` |
| `.github/workflows/ios-build220-validation.yml` | `39643154ff02f29103427aac94d33ce93bb28e97e0fdb74a4d25b5047989124d` |

Dashboard inspection on December 11 Central / December 12 UTC verified TOTP enabled, SMS MFA disabled, no configured Auth hooks, and all seven security email notifications disabled. No setting was changed. The preflight instant for protected configuration is `2026-12-12T01:38:14.809Z`; repeat inspection if more than 24 hours elapses before execution.

Read-only database observation at `2026-12-12T01:38:14.809148Z` confirmed two Auth users, zero sessions, zero MFA factors, zero profiles, zero administrator registry rows, and `billing_release_enabled() = false` on Staging V2 `axlfbhiedcrefyffmfvs`. No account or database write occurred. The receiver/transaction deployments and production subscription entitlements were not changed.

## Protected input and exact scope

Use the existing applicant `solapath-qualification-v2-a14-applicant-dec11@example.invalid` as `accounts.ordinary`. Keep the independent reviewer untouched. The user supplies the applicant's existing password directly in GitHub's encrypted repository secret `SOLAPATH_STAGING_AUTH_CONFIG`; never send it in chat, workflow inputs, code, or artifacts. Use the active Staging V2 publishable key, never a service-role key. Do not reuse the deleted expiry secret.

The job runs 23 baseline, six MFA, and four sign-out assertions. Its success would prove only this ordinary-account subset, including metadata failing to grant owner authority, genuine AAL2 remaining non-owner, and current-session sign-out rejection. It does not provision owner roles or exercise actual self-review/independent-reviewer decisions. It does not qualify A-03, complete A-14, or prove Apple purchases.

Only sanitized phase reports and cleanup metadata may be uploaded. Verify all 33 expected assertions, source SHA, deployment parity, and separate database observations before claiming success. A configuration or transport failure must remain failed or blocked, not be relabeled as authorization proof.

## Cleanup and subsequent stages

The current runner deletes private local credential/session/TOTP files but leaves its remote MFA factor. A failed run may also leave a live session. Do not immediately rerun against that altered fixture. Do not delete the independent reviewer or reuse the retired Run 15 cleanup authorization for either new account. Before reusing the applicant for owner/self-review qualification, use a separately reviewed, supported cleanup/reset path and verify the fixture is ready again. The current report's `requiresDashboardUserCleanup` flag remains true until cleanup is independently verified.

Full A-14 still needs genuine owner AAL1 denials, owner AAL2 positive pending-list control, applicant self-review denial with owner authority, independent reviewer false/null-check denials, protected-table/RPC denial controls, and unchanged request/eligibility/audit snapshots using scoped staging fixtures. Offline coverage exists; live coverage is pending. The generic Edge expiry denial remains blocked separately under Supabase ticket SU-592932.

Next execution requires private credential handoff and explicit authorization for this additional workflow run. Preparation is not authorization or a live pass.
