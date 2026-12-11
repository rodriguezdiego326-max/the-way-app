# Genuine staging session pairing and ban checks

> **V2 scope** — Follow the [new staging record](evidence/STAGING-V2-2026-12-11.md). Earlier hosted runs belong to the deleted project.

This procedure targets only `axlfbhiedcrefyffmfvs` and
`subscription-staging-api`. It prepares two ordinary password sessions, checks
their correct and crossed pairs through the trusted database bridge, then checks
a supported Dashboard ban of account **A** while account **B** remains usable.
The [pairing SQL](staging-session-pairing.sql) is a read-only template, not a
record of hosted execution. The hosted score remains **7/37** until actual
pairing, ban and cleanup evidence is reconciled. Full A-03, Stage A and release
readiness are not established by preparation or a green workflow alone.

Publishing or reading this procedure does not dispatch it. Complete the
required source review and resolve any execution block before the manual run.
This requires no new iPhone build, production change, Apple transaction or
enabled billing control. Original Build 281 and separate staging Build 285
retain their existing evidence.

## Prepare the target and protected input

1. Independently confirm the staging project, reviewed deployed package/version
   and digest, `verify_jwt=true`, all four wrapper flags OFF, billing release
   false, and the three candidate database controls OFF. Record these separately;
   the workflow does not deploy or attest to the hosted package.
2. Inspect Auth settings again: security notifications OFF, Auth Hooks absent,
   TOTP enabled and SMS disabled. The actual observation must be less than
   24 hours old. Confirm staging has no remaining Auth users, identities,
   sessions, active refresh tokens, MFA factors, profiles, administrator rows or
   household fixtures before creating this run's users.
3. In this project's **Authentication → Users → Add user → Create new user**,
   create exactly two confirmed disposable accounts with **Auto confirm**
   checked. The supported creation form sends no confirmation email. Use two
   distinct addresses matching
   `solapath-qualification-[a-z0-9-]{8,80}@example.invalid` and fresh random
   passwords of 20–256 characters. Record the private mapping to aliases `a`
   and `b`. Keep both accounts outside profiles, administrator registries,
   households and MFA enrollment. Do not sign in to them separately.
4. The user enters passwords through the browser's required manual credential
   handoff and places the complete JSON below directly in GitHub's encrypted
   repository secret **`SOLAPATH_STAGING_SESSION_CONFIG`**. Use only this
   project's `sb_publishable_...` key. Do not put passwords, tokens, the filled
   secret or private state in chat, repository files, workflow inputs, logs or
   artifacts. No server key, AuthAdmin call, invitation, password-reset email,
   direct Auth-row insertion or invented session is part of this route.

Replace every placeholder privately. All preflight booleans must reflect the
actual inspection; do not update its timestamp without inspecting again.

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
    "a": {
      "email": "REPLACE_WITH_EXACT_A_SYNTHETIC_EMAIL",
      "password": "REPLACE_WITH_FRESH_A_PASSWORD"
    },
    "b": {
      "email": "REPLACE_WITH_EXACT_B_SYNTHETIC_EMAIL",
      "password": "REPLACE_WITH_FRESH_B_PASSWORD"
    }
  }
}
```

## Run preparation, then pair before banning

1. Review the exact source SHA and release-branch workflow before dispatching
   **iOS Build 220 candidate validation** in
   `rodriguezdiego326-max/the-way-app`. Select
   `codex/ios-subscription-release-integration`, set only
   `run_staging_session_boundaries=true`, and leave `run_staging_auth=false`
   and `reset_staging_auth_sessions=false`. The three protected jobs are
   mutually exclusive and share staging concurrency. Existing app/security jobs
   may also run; they do not perform this hosted qualification.
2. The `manual-staging-session-boundaries` job installs pinned dependencies with
   lifecycle scripts disabled and runs offline guard tests before its sole
   secret-consuming `prepare` step. For each alias, preparation runs baseline
   (23 checks), sign-out (4), then a fresh prepare-ban positive control (2).
   Baseline deliberately changes untrusted user metadata to claim owner/Family
   eligibility; this grants no real administrator or household membership.
3. Download **`staging-session-readiness-<run_id>-<run_attempt>`** as soon as it
   is uploaded. Its only file is `readiness.json`; the upload occurs before
   `check-ban` begins polling. Require `status: "awaiting_operator"`,
   `ordinarySessionCount: 2`, `positiveCandidateControlsPassed: true` and
   `accountAliasToBan: "a"`, with the reviewed source/workflow SHA and exact
   run/attempt/job. Readiness is a nonterminal handoff, not a PASS.
4. Copy the exact `preparationStartedAtUtc`, `preparedAtUtc` and `deadlineUtc`
   values, retaining full precision. The fixed deadline is the earlier of
   **preparedAtUtc + 10 minutes** and either retained token's expiry minus
   60 seconds. Preparation requires at least two minutes remaining when it
   finishes; artifact download consumes part of the window. The job timeout is
   20 minutes, but it does not extend the operator deadline.
5. Before any ban, execute [staging-session-pairing.sql](staging-session-pairing.sql)
   in one trusted SQL session explicitly bound to this staging project. Fill
   only its two exact email placeholders and the three readiness timestamps.
   Use the accounts from this run; do not copy UUIDs or token data into SQL.
   Stop on the first SQL error and ensure `ROLLBACK` completes. Do not save the
   filled SQL as public evidence. The template was reviewed statically; no live
   result is implied by the template itself.

The SQL requires exactly two total Auth users and two total sessions, one active
session per supplied account, each created within the stated preparation
window. Both accounts must be confirmed, ordinary, unbanned and not deleted;
actual administrator, household, profile and MFA fixtures are rejected. The
guard resolves IDs internally into transaction-local settings, switches only to
the existing `service_role`, and invokes the public bridge with no data or schema
changes. It outputs four booleans, two counts and a UTC timestamp, then rolls back.

| Pair | Required value |
| --- | --- |
| A account / A session | `true` |
| B account / B session | `true` |
| A account / B session | `false` |
| B account / A session | `false` |

Require both counts to be `2` and the observed timestamp to precede the deadline.
This run binding depends on the completed positive controls, exact fixture
mapping and no concurrent sign-in, refresh, session creation or other fixture
changes. The SQL does not independently inspect JWT expiry or verify a bearer;
the runner supplies those checks. It proves genuine pairing through the trusted
bridge, not a client-selected-identity API. A failed guard, unexpected inventory,
incorrect boolean or elapsed deadline blocks qualification: do not ban an
account to work around it; proceed to cleanup.

## Ban only A and collect the terminal result

After successful pairing, identify exact account `a` in the staging Dashboard
and apply a bounded **one-hour ban** if that duration is available; otherwise
use a separately recorded short bounded duration. Leave `b` unchanged. Record
the action time, alias and duration without exposing email or account/session
IDs in the evidence. Complete the action while the same job is still waiting
and before `deadlineUtc`.

The runner polls the retained A session at ten-second intervals. Only handler
HTTP 401 with exactly `{"status":"unauthorized"}` advances it; transport
errors, gateway denials or expired tokens do not qualify. Its terminal ban
report must pass all four checks within the original window:

| Check | Required result |
| --- | --- |
| Retained A bearer, candidate status | HTTP 401, handler `unauthorized` |
| Retained A bearer, `get_my_family_adult_review` RPC | HTTP 403, PostgREST `42501` with `active_session_required` |
| Fresh password sign-in for A | HTTP 400 or 403, Auth `user_banned` |
| Unchanged retained B bearer, candidate status | HTTP 200, `disabled`, `checkoutEnabled:false` |

Review **`staging-session-boundaries-sanitized-<run_id>-<run_attempt>`**, retained
for seven days. It contains only `readiness.json`, `preparation.json`, `ban.json`
and `cleanup.json`. Require complete preparation, `ban.json` status `passed`,
`passed:4`, `total:4`, `banBoundaryVerified:true`, and a successful private-file
cleanup receipt. Pairing is independent operator evidence:
`pairingVerifiedByWorkflow` and `fullA03Qualified` deliberately remain false.

The runner binds private state to the same source, workflow, run, attempt and
job, checks file hashes and retained-token lifetime, and consumes its prepared
state once. It refuses replay or a renewed deadline. Do not rerun a phase using
old state, edit a phase marker, reconstruct tokens, or reuse this artifact for
another run. After an interruption, clean up and prepare fresh fixtures for a
new reviewed run.

## Cleanup and evidence reconciliation on every outcome

The workflow always attempts to remove its fixed private runner directory,
including after early failure, timeout or cancellation. This removes local
credential/session files; it does **not** delete hosted users or prove their
sessions are gone. A hard termination can prevent a receipt. Missing or failed
cleanup evidence means cleanup is unverified, even if earlier checks passed.

After success, failure or interruption, delete the exact disposable A and B
users that were created through supported staging Dashboard controls. Do not
delete unrelated users or rely on the ban expiring. Independently verify zero
remaining Auth users, identities, sessions, active refresh tokens and MFA
factors for this isolated run, no synthetic profiles/admin/household remnants,
and unchanged disabled controls. Reconcile the initially empty global inventory
as well; an unexpected third account blocks a blanket cleanup claim. Remove
`SOLAPATH_STAGING_SESSION_CONFIG` through GitHub's secret controls without
reading or publishing its value.

Keep the sanitized artifacts, exact source/workflow SHA and run/attempt,
separately verified deployed version/digest, pairing row, Dashboard ban action,
and independent cleanup counts/time together. Retain failures as failures.
Only that reconciled record can support the two additional A-03 cases; broader
hosted, Apple, production and release gates remain governed by their own
evidence.
