# A-17 secure credential handoff — initial run verified

**December 12, 2026 — version 3 offline candidate:** The [personal-record and
export-device preparation](STAGING-EXPORT-PERSONAL-V3.md) adds 28 explicitly
projected categories (48 total), parent-ownership checks, a guarded schema package
and a separate memory-only export device entry. It has not been installed in
Staging V2, run with genuine sessions or signed for iPhone. Run 17 remains the
original version 1 result; all later expectations and approvals are separate.
Full A-17 and production membership release remain BLOCKED.

The separately approved [Run 17](evidence/A17-RUN17-QUALIFICATION-2026-12-12.md)
passed all 122 bounded client cases at `fb75fa9d950e9912d1c5eaff5f8e99be865f8978`.
Independent fixture, session, source and artifact checks passed. Full A-17 and
production readiness remain BLOCKED. The four secrets below are already saved;
their values were not read during operator verification. The instructions below
preserve the initial handoff procedure and do not authorize another run.

The three users have now signed in. Do not replay the original fresh-user
preflight, reset timestamps, reseed the fixture or rerun the workflow. A later
execution requires a separately reviewed procedure and explicit approval.

The app's later version 2 shared-household/cache implementation is offline only.
This workflow continues to exercise the historical version 1 collector and is
not a version 2 qualification path. Do not dispatch it to qualify the new app
behavior; prepare versioned expectations and a reviewed subsequent-run preflight
first. Stored secrets and the consumed `fb75fa9` approval grant no new execution.

## Password entry

Create these three **repository Actions secrets** in
`rodriguezdiego326-max/the-way-app`. Each value is only the corresponding
existing Supabase password, without JSON, surrounding quotes or an added newline.
Enter passwords directly in GitHub; never send them through chat or tool arguments.

| GitHub secret name | Existing disposable account |
| --- | --- |
| `SOLAPATH_STAGING_A17_PASSWORD_A` | `solapath-qualification-v2-a17-a@example.invalid` |
| `SOLAPATH_STAGING_A17_PASSWORD_B` | `solapath-qualification-v2-a17-b@example.invalid` |
| `SOLAPATH_STAGING_A17_PASSWORD_C` | `solapath-qualification-v2-a17-c@example.invalid` |

Use the distinct 20–256-character passwords already entered in Supabase. Saving
these secrets does not launch or approve a workflow. Do not change other secrets,
recreate the users, sign in manually, or replay the installed seed.

A fourth secret, `SOLAPATH_STAGING_A17_FIXTURE`, holds only `projectRef`,
`actorIds` (A/B/C UUIDs) and the recorded fixture `nonce`. It contains no password,
bearer, refresh token or privileged key. The operator prepares this binding from
the verified installation input. It remains private to avoid publishing actor IDs.
The runner rejects any binding whose seed, verifier or expected-data SHA-256
differs from the pinned [installation record](evidence/A17-FIXTURE-INSTALLATION-2026-12-11.json).

## Concrete run boundary

Use the existing `.github/workflows/staging-expired-token.yml` workflow on
`codex/staging-v2-security`, at the exact commit approved for A-17. Its existing
presence on the default branch permits branch-specific manual dispatch without
merging this work into main or the integration branch. The push filter still
targets only the integration branch; this isolated push cannot trigger it.

The mutually exclusive inputs are:

- `run_staging_a17`: `true`.
- `run_staging_expiry` and `run_staging_a14`: `false`.
- `a17_reviewed_sha`: the complete reviewed commit SHA.
- `a17_preflight_json`: fresh, sanitized operator evidence described below.

The job and executable independently require the exact repository, isolated
branch, workflow path, job name, reviewed source, clean checkout, GitHub-hosted
Linux x64 runner, `workflow_dispatch`, first attempt, and no debug logging. The
dispatch payload must agree with its environment. A rerun, changed ref, stale
preflight, missing secret or simultaneous A-03/A-14 selection fails closed.

All actions are pinned to full commit SHAs. The read-only repository token is
not persisted by checkout. Locked dependencies install with lifecycle scripts,
audit and funding requests disabled. Offline tests execute before the credential
step. Only that step receives the four named secrets; no password is in an input,
command argument, dependency-install environment, source file or output artifact.

The existing local CLI keeps its refusal to run under GitHub Actions. The new CI
entry calls the same collector and endpoint restrictions through an explicit
validated mode; it never removes or falsifies the GitHub environment flag.

## Fresh preflight before dispatch

After obtaining the one-run approval, independently inspect V2, run the existing
read-only fixture verifier and check the dashboard's API/Auth configuration.
Never reapply the seed. Serialize a JSON object with exactly these fields:

| Field | Required value |
| --- | --- |
| `checkedAt` | Current canonical UTC ISO timestamp, never future, at most 15 minutes old when execution starts |
| `apiSchemas` | `['graphql_public', 'public']` as a JSON array |
| `maxRows` | `1000` |
| `fixtureValuesVerified`, `controlsDisabled`, `securityNotificationsOff`, `authHooksAbsent` | All `true`, independently observed |
| `users`, `confirmedFreshUsers`, `emailIdentities` | Each `3` |
| `sessions`, `refreshTokenRows`, `mfaFactors`, `appAdmins`, `adultEligibility` | Each `0` |
| `fixtureRecordSha256` | `67ad8e30aa49db3d329a930ddc73d0190d8187798c0a142bda576b2943b7dd34` |

These are operator attestations, not cryptographic provider proof. Keep the
read-only management result and dashboard observations as independent evidence.
Do not populate the timestamp automatically to disguise old observations. If
the workflow queue makes preflight stale, it must stop; another dispatch requires
a new approval and a fresh inventory. Do not rerun a previous attempt.

## What a live run can establish

The runner performs the existing 122 bounded client cases: up to three password
grants, Auth acceptance of each original bearer, exact listed-category exports,
pagination, cross-account denials, C's shared-household reads, and local sign-out.
An eight-minute monotonic request budget plus one minute reserved for sign-out
fits within the 20-minute job limit. Requests retain their 20-second individual
deadline. Expired bearers are never refreshed for cleanup.

Only the fixed Staging V2 origin and allowlisted Auth/SELECT routes are available.
The run cannot seed, write application data, call Auth Admin/RPC/checkout, alter
privileges, delete users/secrets, change prices or access production. Independent
safe cases continue after a check fails; every required case must pass.

Only `solapath-staging-a17-evidence/receipt.json` is uploaded, for seven days.
It contains fixed classifications, counters, timestamps, commit and workflow-run
identity. Passwords, tokens, raw provider bodies, actor IDs and exported records
are excluded. Run `node scripts/check-staging-export-ci-receipt.mjs receipt.json`
and verify the actual run/source and independent post-run inventory before
accepting even a bounded result. A green job or a well-formed receipt alone is
insufficient. `fullA17Pass`, device, full Stage A and production flags remain false.

Any failed sign-out requires independent session review. Refresh-token row counts
alone do not prove revocation. Cleanup stays manual and separately reviewed;
only these three A-17 accounts and four named secrets are in this fixture scope.

The broader shared-adult/complete-account export requirement, retention/cache
lifecycle, and signed V2 iPhone evidence remain open. A-03 remains BLOCKED;
A-14 retains its scoped PASS; Apple StoreKit and membership release remain BLOCKED.

Provider references checked for this handoff:
[manual branch dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow),
[repository secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets),
[secure use](https://docs.github.com/en/actions/reference/security/secure-use).
