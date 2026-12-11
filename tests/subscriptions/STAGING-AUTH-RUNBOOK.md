# Genuine staging Auth and disabled API qualification

> **V2 scope** — Follow the [new staging record](evidence/STAGING-V2-2026-12-11.md). Earlier hosted runs belong to the deleted project.

This is a preparation and execution guide for the isolated project
`axlfbhiedcrefyffmfvs` and function `subscription-staging-api`. The harness uses
the installed, pinned `@supabase/supabase-js@2.57.4` client. Its offline guard
tests use explicit mock responses and provide **no hosted Auth/MFA PASS**.
Live qualification requires separately captured results from the actual project.

## December 10, 2026 checkpoint

**All 33 ordinary staging authentication checks passed in a single run.**
[Run 48501068830](evidence/STAGING-AUTH-RUN-48501068830/receipt.json) tested a new confirmed identity on the same synthetic
address. The preflight found no earlier sign-in, prior identity, role markers,
sessions, factors, households or admin assignments. The three database controls
were off. The app and isolated security jobs also passed.

| Phase | Result | Evidence |
| --- | --- | --- |
| [Baseline](evidence/STAGING-AUTH-RUN-48501068830/baseline.json) | 23/23 | Sign-in succeeded. Checkout remained disabled. Untrusted role metadata granted no owner access. |
| [MFA](evidence/STAGING-AUTH-RUN-48501068830/mfa.json) | 6/6 | Real TOTP verification produced AAL2. Both AAL2 and retained AAL1 failed to access the owner review list as expected. |
| [Sign-out](evidence/STAGING-AUTH-RUN-48501068830/signout.json) | 4/4 | After a positive control and local logout the API returned 401, the active-session check returned 403 and Auth rejected refresh with 400. |

Supabase logged successful enrollment, challenge and verification, followed by
HTTP 204 on logout. Independent reads found one verified challenge, zero sessions
and zero unrevoked refresh tokens. Private runner files were removed. At that
inspection the new disposable account and its verified MFA factor remained.

[Staging cleanup](evidence/STAGING-AUTH-CLEANUP-48501068830.json) removed the test user and verified factor.
The independent read at 14:59 UTC found zero users, identities, factors,
challenges, sessions and unrevoked refresh tokens. All three database controls
remained off. After access verification, GitHub Actions no longer listed the
staging secret. The other four repository secret names matched the original
list. No secret values were read.

### Previous enrollment interruption

The [isolated session cleanup](evidence/STAGING-AUTH-RUN-48498969727/receipt.json)
returned HTTP 204, followed by an independent read showing zero sessions and
zero factors. The synthetic metadata from the prior attempt remained.
[Run 48499168009](evidence/STAGING-AUTH-RUN-48499168009/receipt.json) then
confirmed all 23 baseline checks, including HTTP 401 with the specific platform
format code. The app and isolated security jobs passed. The Auth job failed:
enrollment returned HTTP 200, but no challenge or verification request was
observed. One AAL1 session and one unverified TOTP factor remained. Private
runner state was removed, so the enrollment cannot be resumed.

The [Dashboard cleanup](evidence/STAGING-AUTH-CLEANUP-48499168009.json) removed both
disposable users. The independent read at 07:58 UTC confirmed zero Auth users,
sessions and MFA factors, with no identity rows or active refresh tokens for
either old account. The three database controls remained off.

An offline reproduction found that an inline enrollment QR response over 64 KiB
can interrupt the original runner after account enrollment. The hosted logs
provided no response length. The revised runner permits up to 512 KiB only for
a successful validated TOTP enrollment and keeps 64 KiB for all other responses.
The MFA report records a boolean `enrollmentExceededDefaultLimit`, never a size
or QR payload. An incomplete MFA phase may emit a fixed failure code instead of
a generic error. The successful retry reported `enrollmentExceededDefaultLimit: true`.
This confirms the new response exceeded the earlier bound. The previous failed
response size remains unknown.

### Earlier attempts

**The first genuine ordinary baseline passed 22 of 23 checks and failed overall.**
The staging API version 2 passed the six earlier live startup and anonymous
checks. Its 12 returned source files match the reviewed 14-file CI package.
The two files omitted by provider readback remain identified in the
[version 2 qualification receipt](evidence/STAGING-API-V2-QUALIFICATION-2026-12-10.json).
The [Auth preflight](evidence/STAGING-AUTH-PREFLIGHT-2026-12-10.json)
records the original settings inspection and empty fixture.

[Manual run 48494210958](evidence/STAGING-AUTH-RUN-48494210958/receipt.json)
stopped during configuration preparation, before any Auth child started.
Temporary runner files were removed. The aggregate inspection found one user,
zero sessions, zero factors, and the three database controls OFF. The subsequent
[diagnostic run 48495028395](evidence/STAGING-AUTH-RUN-48495028395/receipt.json)
reported `strong_synthetic_password_required` before all three phases. The user
confirmed the original account's password was below the minimum. Following the
[replacement-account handoff](evidence/STAGING-AUTH-CREDENTIAL-CORRECTION-2026-12-10.json),
the user created the confirmed replacement and updated GitHub's encrypted
configuration. Both accounts were removed in the 07:58 UTC cleanup.

[Run 48497165971](evidence/STAGING-AUTH-RUN-48497165971/receipt.json), source
`e136838e0735d6f9c526f0a840438b601bdbb73f`, completed the ordinary baseline.
Real password sign-in at AAL1, disabled checkout, the ordinary role and review
boundaries before and after the metadata update, Family denials, absent-row
revocation, and both direct privileged RPC denials passed. Only `invalid_bearer`
failed. The malformed token received HTTP 401, recorded as `auth_or_transport`
with no recognized code. The earlier anonymous probe checked only its HTTP
status. A separate reproduction with the same dummy token identified the
platform's `UNAUTHORIZED_INVALID_JWT_FORMAT` response. The updated harness
recognizes that exact code with HTTP 401 only for `invalid_bearer` and reports
`platform_auth_preflight`. This preserves the original failed run and its
recorded layer. The live application and its authorization checks are unchanged.

**MFA and sign-out did not run in that first attempt.** The runner removed its private files. The
post-run aggregate inspection found one session and zero factors. The
[pre-MFA reset procedure](#session-reset-before-mfa) below applies only to this
interrupted ordinary account. It has since been removed. See the
[deletion and recovery evidence](evidence/DELETION-AND-RECOVERY-2026-12-10.md) for later staging checks.

## Supported route and scope

Create disposable, confirmed users through **Authentication → Users → Add user →
Create new user** in this staging project's Dashboard, with **Auto confirm**
checked. The observed form states that creating a user this way does not send a
confirmation email. Do not use Send invitation, signUp, email OTP, password reset,
or phone authentication. This avoids deploying a privileged qualification runner.
Supabase's server-side [createUser API](https://supabase.com/docs/reference/javascript/auth-admin-createuser)
supports auto-confirmation; the [Python API reference](https://supabase.com/docs/reference/python/auth-admin-createuser)
explicitly documents that admin creation does not send confirmation email.

The harness never calls AuthAdmin, creates users, retrieves a server key, inserts
Auth rows, signs JWTs, enables a billing flag, or sends an Apple transaction.
Its actual Auth mutations are password sign-in/refresh/sign-out, changes to the
synthetic user's untrusted metadata, and optional TOTP enrollment/verification.
Ban, unban, and hard deletion use the supported Dashboard controls.

The candidate's revoke exception remains intact: a request using a fresh unrelated
invitation UUID must return `{status:"ok",result:false}`. This is an **absent-row
A-06 subset**. It does not create a seat fixture, prove revocation of a real seat,
or establish that every action is disabled. The candidate may execute a
zero-matching-row update for that request.

## Preconditions

1. Verify the exact staging project and reviewed deployed wrapper/package.
   Keep gateway `verify_jwt=true`, the wrapper's four flags OFF, and all three
   candidate database controls OFF. No notification or worker function is part
   of this harness.
2. Record a fresh read of staging Auth configuration: security notification
   emails OFF, no configured Auth Hooks, TOTP enabled, and SMS disabled.
   The preparation session observed those settings without changing them.
   [Security emails](https://supabase.com/docs/guides/auth/auth-email-templates)
   can otherwise send when a verification method is added/removed. A newly
   created project alone is not proof that notifications/hooks remain off.
   The preparation observations are recorded in
   [the December 9 preflight](evidence/STAGING-AUTH-PREFLIGHT-2026-12-09.json)
   and [the December 10 inspection](evidence/STAGING-AUTH-PREFLIGHT-2026-12-10.json).
3. Create one ordinary synthetic user with a random password of 20–256
   characters. Use an address matching
   `solapath-qualification-<random-lowercase-suffix>@example.invalid`.
   An optional separate `owner` user requires a real profile and an active
   `private.app_admins` APP_OWNER row inserted by the trusted operator. The
   harness cannot grant that role. It checks the server role before relying on it.
4. Keep these users outside all households. The self-review read expects null.
   No real names, addresses, payment data, documents, or user content are needed.
5. Follow the browser's credential-entry/handoff requirements when using the
   Dashboard. Do not substitute a secret-extracting endpoint for a required
   supported credential step.

### Smallest credential handoff

Prepare the locked host, reviewed workflow source, non-secret configuration, and
synthetic email first. If the browser requires user control to create the new
password, hand over the already-open staging Create new user form. The user can
place the complete test configuration directly into GitHub's encrypted
repository-secret field using the manual route below. No password is needed in
chat or in a manually shared workspace file. Do not reuse a real account's
password or retrieve a password from browser storage.

Browser takeover does not itself transfer a credential into the Node harness.
Use a protected credential-entry capability only if the active browser's
documentation explicitly supports that exact operation. If no supported
protected input path is available, finish the reviewed host/harness preparation
and leave genuine Auth qualification pending. No password or real session is
needed to run the offline guard tests.

## Manual GitHub Actions protected-input route

The existing `ios-build220-validation.yml` workflow is registered on the
repository's default branch. Its release-branch version adds a separate Auth job
behind `workflow_dispatch`, the exact repository/release ref, and the explicit
`run_staging_auth=true` input. The separate session reset uses
`reset_staging_auth_sessions=true`. Both inputs default to false. Select only
one per manual dispatch. Push and pull-request events cannot enter either
protected job. Existing app/security jobs may also run during a manual dispatch.

Before dispatch, verify the deployed locked staging API
is healthy and record its package digest/version separately. The workflow does
not deploy or independently attest to that deployment. Review the exact source
SHA to be run; the selected release branch must still point to it. Checkout uses
the immutable dispatch `github.sha` with persisted checkout credentials disabled.
The preparation does not authorize running an arbitrary future revision.

1. The user creates one confirmed, ordinary, disposable account in the staging
   Dashboard with a fresh password. Keep it outside households and administrator
   registries.
2. In this repository's [Actions secrets settings](https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions),
   choose **New repository secret**, name it
   `SOLAPATH_STAGING_AUTH_CONFIG`, and paste the complete configuration JSON
   shown below directly into GitHub's Secret field. Include only the
   `accounts.ordinary` entry, then click **Add secret** before returning browser
   control. Do not paste the value into chat, a repository
   file, workflow input, issue, or run log.
3. The preflight timestamp and four booleans must reflect an actual operator
   inspection within the preceding 24 hours. The workflow never generates newer
   evidence or changes those values to pass validation. Refresh the observation
   and secret through the same protected UI if it has become stale.
4. Open the registered **iOS Build 220 candidate validation** workflow, choose
   `codex/ios-subscription-release-integration`, verify its reviewed source SHA,
   enable only `run_staging_auth`, leave `reset_staging_auth_sessions` false,
   and dispatch manually.
5. Review the separate Auth job and its sanitized artifact. A complete ordinary
   pass requires 23 baseline, 6 MFA, and 4 sign-out assertions in one run.
   At the end of qualification, delete remaining disposable users through the staging
   Dashboard. Verify removal of native sessions, factors, and any matching
   synthetic profiles. Remove the encrypted repository secret through GitHub.

[GitHub documents repository-secret entry](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)
under Settings → Secrets and variables → Actions. Its
[manual workflow documentation](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)
supports selecting a branch of an already registered workflow. No default-branch
write, automatic Auth trigger, or new workflow registration is required here.

The Auth job uses Node 22 and `npm ci --ignore-scripts` before exposing the
secret to its sole consumer step. The fixed-purpose CI helper validates the
manual event/repository/ref/source, rejects an owner entry, creates a `0700`
directory under `RUNNER_TEMP` outside checkout, and writes `0600` credential
and state files under `umask 077`. It then runs exactly:

```text
baseline ordinary
mfa ordinary
signout ordinary
```

Only these phases run in this Auth job. It never calls AuthAdmin, creates users,
assigns roles, bans/deletes users, supplies Apple proofs, invokes the
notification/worker endpoints, or changes release flags. It keeps the already
documented absent-row Family revoke negative in the baseline.

The helper captures child output in memory and reconstructs reports from fixed
field/name/code allowlists. Raw stdout, stderr, credentials, refresh/access
tokens, TOTP secrets, emails, and account IDs are not uploaded. The artifact
contains only sanitized phase JSON, a source/time/run summary, and a cleanup
receipt, retained for seven days. The report explicitly leaves full Stage A,
Apple lifecycle, full app deletion, and deployed-host-digest verification false.

Private files are removed in the helper's `finally` block and again in an
`always()` workflow cleanup step. This is local file cleanup, not account
cleanup. **Dashboard user deletion is required even after a passing run:** the
test account and MFA factor remain. A failed or interrupted phase may also leave
an active session. Every report retains
`requiresDashboardUserCleanup:true` and
`dashboardUserDeletionVerified:false`; a verified current-session sign-out
does not change those fields.

CI discards private state, so an interrupted CI run cannot resume the local
ban/delete sequence. A configuration-only block may reuse an untouched fixture
when the sanitized report shows `authPhaseAttempted:false` and a fresh aggregate
inspection confirms zero sessions and factors. The interrupted baseline described
below has a separate recovery procedure. For other failed Auth attempts, clean
up the old fixture and prepare a new one. If the runner stops before producing
a cleanup receipt, local cleanup remains unverified. A repository secret persists
until removed through GitHub's supported controls.

Configuration diagnostics use fixed, allowlisted codes for missing/invalid JSON,
target/schema/preflight/account validation, and the password-strength guard.
Unknown failures use a generic code. No diagnostic includes a supplied value,
password length, account identifier, JSON parser message, or raw exception.
Correct protected input through the supported secret-entry UI; never weaken a
validation rule to make an invalid configuration run.

### Session reset before MFA

**Historical procedure, already completed in run 48498969727.** The subsequent
MFA attempt ruled out another pre-MFA reset. The test user was later deleted.

Use this recovery only for the confirmed replacement ordinary account from
[run 48497165971](evidence/STAGING-AUTH-RUN-48497165971/receipt.json). The
baseline wrote untrusted metadata claiming `APP_OWNER`, a Family plan, and adult
eligibility. The server still reported no administrator role and denied owner
review. Global sign-out leaves those metadata values in place. A later baseline
on this account therefore repeats the metadata update against an already altered
fixture. Preserve the first run as evidence of the original change.

1. Check the failed baseline's sanitized report and cleanup receipt. It must
   show a complete validated baseline with only the malformed-bearer assertion
   failed, `mfaPhaseAttempted:false`, and both later phases `not_run`. Verify the
   protected configuration still targets the same replacement account. Confirm
   the staging project, disabled controls and current Auth preflight. Keep the
   observed `checkedAt` unchanged unless the settings are inspected again.
2. Independently inspect staging before reset. Confirm only the two expected
   disposable users, one session belonging to the replacement, zero MFA factors,
   no profiles, app admins, households or memberships, and all three database
   controls OFF. If MFA was attempted, a factor exists, or the interrupted
   account cannot be identified confidently, stop this recovery path. Use
   Dashboard cleanup and a fresh disposable account for the next full run.
3. In **iOS Build 220 candidate validation**, select the reviewed release branch
   and SHA. Use a separate `workflow_dispatch` with only
   `reset_staging_auth_sessions=true`. Leave `run_staging_auth=false`. The
   `manual-staging-auth-session-reset` job signs in with the same ordinary
   account. It verifies the AAL1 subject and email with Auth, checks the three
   metadata markers, confirms there are no factors including unverified ones,
   and requires both the administrator role and self-review RPCs to return null.
   It then requests `signOut({ scope: 'global' })` for that account's sessions.
   The job keeps credentials and state in memory and uses the user's own
   session. It performs no metadata updates or direct Auth table writes.
4. Review `run-summary.json` and `cleanup.json` in
   `staging-auth-session-reset-sanitized-<run_id>-<run_attempt>`. Require
   `accepted_pending_independent_inventory`, `globalSignoutAccepted:true` and
   an actual HTTP 2xx `globalSignoutHttpStatus` from the native logout request.
   The client can suppress some logout errors. The receipt deliberately retains
   `sessionRemovalVerified:false`. Independently inspect staging even if the
   reset is blocked, since the reset sign-in can create another session.
   Verify **zero sessions and zero factors** with the same two users, no
   profiles, admins, households or memberships, and all three controls OFF.
   Record the observed time and aggregate counts. If
   either check fails or cannot be verified, clean up the fixture through the
   Dashboard and start with a new disposable user.
5. After both checks pass, dispatch the reviewed qualification separately with
   only `run_staging_auth=true`. Start at baseline with fresh private state.
   Keep all prior results intact. A global reset contributes no qualification
   assertions and cannot satisfy the local sign-out, retained bearer, or refresh
   checks. Complete Dashboard cleanup of remaining test accounts and remove the
   encrypted repository secret even if all 33 assertions pass.

## Private inputs

Use an owner-controlled directory outside the repository with mode `0700`.
The JSON configuration and each account's separate state file must be regular,
owned files with mode `0600`; symlinks and repository paths are rejected. State
is created atomically by the harness and contains real access/refresh tokens and,
after MFA, a TOTP secret. Never put either file in a commit, artifact, chat, log,
shared evidence package, or shell argument.

Configuration shape (replace all placeholders privately):

```json
{
  "projectRef": "axlfbhiedcrefyffmfvs",
  "origin": "https://axlfbhiedcrefyffmfvs.supabase.co",
  "functionSlug": "subscription-staging-api",
  "publishableKey": "REPLACE_WITH_THIS_PROJECT_PUBLISHABLE_KEY",
  "preflight": {
    "checkedAt": "REPLACE_WITH_ACTUAL_UTC_READ_TIME",
    "securityNotificationsOff": true,
    "authHooksAbsent": true,
    "totpEnabled": true,
    "smsDisabled": true
  },
  "accounts": {
    "ordinary": {
      "email": "solapath-qualification-REPLACE@example.invalid",
      "password": "REPLACE_WITH_RANDOM_PASSWORD"
    }
  }
}
```

Only a modern `sb_publishable_...` key is accepted. Set
`SOLAPATH_STAGING_AUTH_CONFIG` and `SOLAPATH_STAGING_AUTH_STATE` to the two
absolute private file paths. The environment contains paths, not passwords or
tokens. To add an optional owner, add an `owner` email/password entry and use a
different state-file path for its phases. Do not reuse production credentials.

## Commands and expected evidence

These preparation commands make no network requests:

```sh
node scripts/verify-subscription-staging-auth.mjs --dry-run
node --test scripts/test-subscription-staging-auth.mjs
```

Run one live phase at a time after prerequisites are met:

```sh
node scripts/verify-subscription-staging-auth.mjs baseline ordinary
node scripts/verify-subscription-staging-auth.mjs mfa ordinary
node scripts/verify-subscription-staging-auth.mjs signout ordinary
node scripts/verify-subscription-staging-auth.mjs prepare-ban ordinary
```

Use the Dashboard to ban this synthetic user for a bounded duration, then:

```sh
node scripts/verify-subscription-staging-auth.mjs check-ban ordinary
```

Unban that user through the Dashboard, then:

```sh
node scripts/verify-subscription-staging-auth.mjs prepare-delete ordinary
```

Hard-delete that synthetic Auth user through the Dashboard, then:

```sh
node scripts/verify-subscription-staging-auth.mjs check-delete ordinary
```

| Phase | Required result and interpretation |
| --- | --- |
| baseline | Actual password session and Auth getUser identity match; status HTTP 200 with disabled checkout; strict request validation; gated Family actions HTTP 403; unrelated revoke false; direct service RPC execution denied. Refreshed user metadata claiming APP_OWNER/Family/adult eligibility must not change the actual registry role. |
| mfa | Real enroll → challenge → verify upgrades this session to AAL2. Ordinary users remain denied owner-review access. An actual registered owner gets a pending-review array at AAL2, while the retained AAL1 bearer remains denied with mfa_required. No eligibility approval is submitted. |
| signout | Native local signOut succeeds; the still-unexpired retained bearer gets handler HTTP 401 and the active-session RPC gets 42501/active_session_required; refresh fails with a specific session/refresh-token error. |
| prepare-ban / prepare-delete | Fresh password sign-in and disabled status establish a successful control immediately before the Dashboard action. The private state preserves this exact bearer for comparison. |
| check-ban | Retained bearer is rejected by the candidate and active-session RPC; new password sign-in returns user_banned. The ban is not described as global JWT revocation. |
| check-delete | Retained bearer is rejected by both protected paths, new sign-in returns invalid_credentials, and refresh is rejected. This proves the Auth/session boundary only. |

Each output includes only fixed case names, aggregate counts, status/error codes,
and the observed response layer. Store sanitized outputs with the exact source,
host-package digest, deployed version, execution time, and independently recorded
Dashboard action. Do not copy raw SDK errors, request headers, or private state.

[Edge gateway verification](https://supabase.com/docs/guides/functions/auth-headers)
runs before the handler and supports both legacy and asymmetric user JWTs.
An API key alone is not user authentication. The harness sends a publishable key
in `apikey` and the genuine user's JWT in `Authorization`. A gateway 401 can
count as a missing/invalid-token rejection, but the retained-session cases
specifically require the candidate's `unauthorized` response. Those cases do
not identify whether Auth getUser or the database session bridge rejected first.

## Resume, cleanup, and limits

- Every retained bearer must have more than 60 seconds before its actual expiry.
  An expired bearer blocks the phase; it cannot count as a revoked/banned/deleted
  session PASS. A fresh prepare phase is required before repeating a Dashboard
  action. The configured AAL1-to-MFA time limit also applies; perform MFA promptly.
- In a local run with retained private state, if sign-out succeeded but a later
  check failed transiently, rerun `signout`
  while the saved bearer is still unexpired. The saved post-logout checkpoint
  skips restoring an active session and repeats only the rejection checks.
- A failed initial baseline may leave a real session and synthetic metadata;
  a failed MFA phase may leave an enrolled factor. Neither is a qualification
  PASS. A locally retained state file preserves the fixture identity and factor
  for cleanup. Do not force a stage marker or forge a token to continue. Except
  for the [documented pre-MFA interruption](#session-reset-before-mfa), resolve
  the failure, remove the affected synthetic user using the Dashboard, and
  restart with a new user and state file if the initial phase cannot complete.
- Ban/deletion phases retain their pending marker after an unsuccessful check.
  Verify the intended Dashboard action and rerun while the bearer is unexpired.
  If the prepare phase itself fails its positive disabled-status control, its
  in-progress marker cannot enter the check phase. Fix the control and rerun
  prepare successfully before performing the Dashboard action.
  Do not alter project JWT expiry to make the test pass. For an expired pending
  ban test, unban first and prepare a new session. An already deleted user needs
  a new complete fixture sequence.
- Delete every synthetic Auth user, including any optional owner and abandoned
  attempts. Verify Auth users/sessions/factors and the matching profile/admin
  fixtures are removed, and that no seat/review/eligibility fixture was created.
  Hard deletion cascades native session/refresh records; verify observed cleanup
  rather than assuming it. If another test created a household, its owner FK
  restriction requires separate reviewed household cleanup before Auth deletion.
- After cleanup, remove the private credentials and state files. Preserve only
  sanitized reports. The TOTP exercise is server/API qualification, not a
  physical authenticator UX test.

[Sign-out](https://supabase.com/docs/guides/auth/signout) revokes affected refresh
sessions but a previously issued JWT can remain cryptographically valid until
expiry. [User management](https://supabase.com/docs/guides/auth/managing-user-data)
documents the same distinction for deletion and explains that a temporary ban
does not revoke existing sessions. The candidate's database session/user checks
are therefore part of the acceptance criteria. [TOTP enrollment](https://supabase.com/docs/reference/javascript/auth-mfa-enroll)
is initially unverified; verification promotes the current session to AAL2 and
logs out other sessions.

The baseline provides partial A-01/A-02/A-04/A-05/A-06/A-07/A-13/A-14 evidence.
The A-13 check covers only an empty self-review read. MFA adds the ordinary
AAL2 role boundary to A-14. Verified sign-out adds the current-session case to A-03.
They do not qualify genuine expired-token handling, cross-account session pairing,
outage injection, paid lifecycle, real Family consent/revocation,
adult attestation, notifications/workers, full app deletion/export, recovery,
App Store purchases, or the entire Stage A matrix.
