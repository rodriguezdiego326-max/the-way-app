# Genuine staging Auth and disabled API qualification

This is a preparation and execution guide for the isolated project
`ovtkhdsvbkvqjbkujrqw` and function `subscription-staging-api`. The harness uses
the installed, pinned `@supabase/supabase-js@2.57.4` client. Its offline guard
tests use explicit mock responses and provide **no hosted Auth/MFA PASS**.
Live qualification requires separately captured results from the actual project.

**Current readiness — December 10, 2026:** the existing staging API version 2
has passed the six bounded live startup/anonymous checks. Its 12 returned source
files match the reviewed 14-file, frozen-lock CI package; the two files omitted
by provider readback remain explicitly identified in the
[version 2 qualification receipt](evidence/STAGING-API-V2-QUALIFICATION-2026-12-10.json).
The [Auth preflight](evidence/STAGING-AUTH-PREFLIGHT-2026-12-10.json)
records the earlier non-delivering settings and empty fixture. The user has
since created one confirmed ordinary disposable account and saved the encrypted
repository secret; its value was not read. [Manual run 48494210958](evidence/STAGING-AUTH-RUN-48494210958/receipt.json)
stopped during configuration parsing/validation, before any Auth child started.
All three phases remain **NOT RUN**. Temporary runner files were removed;
fresh aggregate inspection still found one user, zero sessions, zero factors,
and the three database controls OFF. The subsequent
[diagnostic run 48495028395](evidence/STAGING-AUTH-RUN-48495028395/receipt.json)
reports `strong_synthetic_password_required`. This fixed code means the
password field is not a string of 20–256 characters; it does not disclose its
value or exact length, or establish a password mismatch. No Auth child ran.

Correct the encrypted JSON through GitHub's supported secret-edit form. Use the
exact password of the disposable Supabase account as a string of 20–256
characters. If that account's actual password is shorter, correct the account
through supported controls as well; editing only GitHub does not change the
account's password. New credential entry requires user control. Keep the
observed preflight timestamp unchanged unless a new settings inspection occurs.

The user subsequently confirmed the actual test-account password is below the
required minimum. The observed Dashboard provides email recovery but no direct
password-edit control. A [replacement-account handoff](evidence/STAGING-AUTH-CREDENTIAL-CORRECTION-2026-12-10.json)
now has the supported Create new user form prepared with Auto confirm checked,
and the GitHub template updated to that replacement's synthetic email. Neither
form has been submitted. The user must enter the same new 20–256-character
password in both forms. The prior fixture remains untouched pending cleanup;
expect two disposable Auth users after creation but run only the replacement
ordinary account. Verify zero sessions/factors/admins and the three controls OFF
before dispatch. Final cleanup must cover both disposable users and the secret.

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
   [STAGING-AUTH-PREFLIGHT-2026-12-09.json](evidence/STAGING-AUTH-PREFLIGHT-2026-12-09.json).
3. Create one ordinary synthetic user with a random password of at least
   20 characters. Use an address matching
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
`run_staging_auth=true` input. That input defaults to false. Push and pull-request
events cannot enter the Auth job. Existing app/security jobs retain their normal
behavior and may also run during a manual dispatch.

This is a **prepared route**, not evidence that credentials were configured or
that genuine Auth passed. Before dispatch, verify the deployed locked staging API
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
   explicitly enable `run_staging_auth`, and dispatch manually.
5. Review the separate Auth job and its sanitized artifact. Afterward, delete the
   disposable Auth user through the staging Dashboard and verify removal of its
   native sessions/factors and any matching synthetic profile. Remove the
   repository secret when the qualification attempt is finished.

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

The CI state is deliberately not retained, so an interrupted CI run cannot resume
the local ban/delete sequence. If a run reached an Auth child, clean up the old
fixture and prepare a new one before another attempt. A configuration-only block
may reuse the untouched disposable fixture only when the sanitized report shows
`authPhaseAttempted:false` and a fresh aggregate inspection confirms no sessions
or MFA factors. This exception does not apply to a partial Auth run. If the
runner stops before a cleanup receipt is produced,
local cleanup is unverified; do not infer it from a phase PASS. A repository
secret persists until the user removes it through GitHub's supported controls.

Configuration diagnostics use fixed, allowlisted codes for missing/invalid JSON,
target/schema/preflight/account validation, and the password-strength guard.
Unknown failures use a generic code. No diagnostic includes a supplied value,
password length, account identifier, JSON parser message, or raw exception.
Correct protected input through the supported secret-entry UI; never weaken a
validation rule to make an invalid configuration run.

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
  "projectRef": "ovtkhdsvbkvqjbkujrqw",
  "origin": "https://ovtkhdsvbkvqjbkujrqw.supabase.co",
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
- If sign-out succeeded but a later check failed transiently, rerun `signout`
  while the saved bearer is still unexpired. The saved post-logout checkpoint
  skips restoring an active session and repeats only the rejection checks.
- A failed initial baseline may leave a real session and synthetic metadata;
  a failed MFA phase may leave an enrolled factor. Neither is a qualification
  PASS. The state file preserves the fixture identity/factor for cleanup. Do not
  force a stage marker or forge a token to continue. Resolve the failure, remove
  the affected synthetic user using the Dashboard, and restart with a new user
  and state file if the initial phase cannot complete.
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

These phases provide partial A-01/A-02/A-03/A-04/A-05/A-06/A-07/A-14 evidence.
They do not qualify genuine expired-token handling, cross-account session pairing,
outage injection, paid lifecycle, real Family consent/revocation,
adult attestation, notifications/workers, full app deletion/export, recovery,
App Store purchases, or the entire Stage A matrix.
