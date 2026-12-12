# SOLAPATH genuine expired-token qualification — secure operator handoff

**BLOCKED.** [Run 15](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48897827768) completed all three expiry probes on V2. Auth 403 and PostgREST 401 carried explicit expiry reasons; Edge 401 carried a general asymmetric-JWT rejection. The [review](evidence/A03-EXPIRY-RUN15-REVIEW.md) preserves the original failed receipt and independent provider observations. The one authorized workflow run has been used. Do not dispatch a retry without a newly reviewed purpose and separate authorization. Run 12 remains historical evidence from the retired project.

The owner deleted the previous staging project. Use only [V2](evidence/STAGING-V2-2026-12-11.md). Recheck the source commit, project and workflow before a manual run. Do not reuse the old account or secret contents.

## Fixed staging-only scope

- Supabase project **SOLAPATH Staging V2** (ref **axlfbhiedcrefyffmfvs**), function **subscription-staging-api**, JWT verification ON.
- GitHub repository **rodriguezdiego326-max/the-way-app**, branch **codex/ios-subscription-release-integration**.
- [Manual workflow: SOLAPATH staging expired-bearer qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/workflows/staging-expired-token.yml).
- The manual job has a bounded 105-minute timeout and only accepts genuinely issued tokens with a remaining lifetime between two and 90 minutes. Running a long job can consume GitHub Actions minutes. It never automatically deletes a hosted test user.

## Preflight and one disposable account

1. Inspect the **exact staging project** before creating anything. Require zero Auth users, identities, sessions, refresh tokens, MFA factors, profiles, App Owner rows and other synthetic fixtures. Security notification emails must be OFF; Auth Hooks absent; TOTP enabled; SMS disabled. Recheck these settings afresh, because an earlier observation is not proof of current state.
2. Verify the staging function's deployed source/version and JWT gateway, and confirm that all four effective runtime billing flags plus database purchase-binding, premium/feature enforcement and grace switches are OFF. Never alter production token expiration or billing for this test.
3. Open [staging Authentication Users](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/auth/users), select **Add user → Create new user**, check **Auto confirm**, and create **one** confirmed disposable account. Use a fresh address matching `solapath-qualification-<8 to 80 lowercase letters, digits or hyphens>@example.invalid`. Use a fresh random **20–256-character** password. Do not send an invitation, signup email or OTP, add a phone number, enroll MFA, add a profile/household, or grant an App Owner role. Do not sign in separately.
4. In [GitHub Actions repository secrets](https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions), create temporary encrypted secret **SOLAPATH_STAGING_EXPIRY_CONFIG**. Fill the exact JSON template below with publishableKey left null (the runner pins the V2 public key), actual confirmed synthetic email, its fresh password, and the **real UTC time of the settings inspection**. Enter passwords in GitHub's protected UI only, never in ChatGPT, source code, logs, workflow inputs or screenshots. All four preflight booleans must represent actual observations.

Unfilled template (not a working credential):

```
{
  "projectRef": "axlfbhiedcrefyffmfvs",
  "origin": "https://axlfbhiedcrefyffmfvs.supabase.co",
  "functionSlug": "subscription-staging-api",
  "publishableKey": null,
  "preflight": {
    "checkedAt": "REPLACE_WITH_ACTUAL_UTC_INSPECTION_TIME",
    "securityNotificationsOff": true,
    "authHooksAbsent": true,
    "totpEnabled": true,
    "smsDisabled": true
  },
  "accounts": {
    "ordinary": {
      "email": "REPLACE_WITH_CONFIRMED_SYNTHETIC_EMAIL",
      "password": "REPLACE_WITH_FRESH_20_PLUS_CHARACTER_PASSWORD"
    }
  }
}
```

The runner requires a preflight younger than 24 hours from the input or pinned independent inspection. It rejects malformed account sets, additional fields or accounts, server-side keys and incorrect project identifiers. Do not update the timestamp without reinspecting.

## After separate authorization and review of the integrated SHA

1. In GitHub Actions open the manual workflow, choose **Run workflow** and select the exact release-integration branch. Enable only **run_staging_expiry=true**. If this is OFF, the manual genuine-auth job is skipped and only offline checks run.
2. The runner checks the exact repository/ref/commit, signs in to Supabase Auth with the disposable password, verifies the genuine issuer, subject, session ID and expiration claim, then confirms both Auth user identity and the staging handler's disabled checkout status while the original access token is still valid.
3. It holds the **unchanged** originally issued access token in ephemeral runner memory, never refreshes it, and after its original expiration tries the Auth user endpoint, staging subscription API and PostgREST self-review endpoint. Each probe starts at least 65 seconds beyond exp. Require three independent explicit expiry denials. A generic denial, a successful response, clock regression below the margin, or malformed or missing evidence blocks qualification. No JWT is signed or modified; no Auth Admin, production, Apple or billing endpoint is called.
4. The sanitized artifact is named **staging-real-expired-bearer-{runId}-{attempt}** and contains a single receipt. Check schema 2, exact source SHA and run ID, expiryWaitVerified=true, expiryMarginMs=65000 and all three reasons below. Require **status passed**, five passing cases, **genuineExpiredBearerQualified true**, **fullA03Qualified false**, and **requiresDashboardUserCleanup true**. These labels represent only the actual manual run, not mocked offline tests.
5. **On every outcome**, remind the owner to review and manually remove only the exact disposable account and temporary GitHub secret when no longer needed. Do not delete accounts, secrets or the staging project automatically. After the owner reports cleanup, independently verify zero user, identity, session, refresh, MFA, profile and App Owner records and all billing switches still OFF. Preserve failures accurately. Never reuse a retired credential or old run's token.

| Layer | Required denial |
| --- | --- |
| Auth | 401 or 403 with bad_jwt and an allowlisted token-expired message |
| Edge | 401 with explicit JWT_EXPIRED or matching Auth expiry evidence; generic gateway codes are diagnostics only |
| PostgREST | 401 with PGRST303 or legacy PGRST301 and exact JWT expired message |

[Supabase Auth](https://github.com/supabase/auth/blob/3272cc4d3e9abbacc11c7699ecaa76ca0015119f/internal/api/auth.go#L138) wraps parse and verification failures in the same forbidden error. [PostgREST](https://github.com/PostgREST/postgrest/blob/0cbd275cb55fa5d329e5e20ed1da05f9e3664bcf/src/library/PostgREST/Error.hs#L651-L664) distinguishes the claim failure in its message and [allows 30 seconds of skew](https://github.com/PostgREST/postgrest/blob/0cbd275cb55fa5d329e5e20ed1da05f9e3664bcf/src/library/PostgREST/Auth/Jwt.hs). These are upstream references. Hosted versions and the Edge JWT_EXPIRED fixture remain unconfirmed. If Edge only returns Invalid JWT or unauthorized, retain BLOCKED pending independent sanitized provider evidence. Never disable gateway verification. Reconcile the reviewed request paths, unchanged billing flags, and cleanup separately before updating the scenario register.

The diagnostic follow-up recognizes only five documented gateway authentication codes from the body or `sb-error-code` header. It retains fixed failure labels such as `gateway_asymmetric_jwt_rejected` and, on blocked Edge rows only, the exact allowlisted `gatewayErrorCode` from the header; unknown header text is discarded. These general codes remain failures even if the same bearer produces explicit Auth and PostgREST expiration evidence. Conflicting header/body classifications also fail. This improves failure attribution without expanding the accepted pass cases or rewriting Run 15. The [parallel integration review](evidence/STAGING-EXPIRY-RUN-48897827768/README.md) and its original receipt are preserved as separate evidence.

## Offline receipt review

Download the original artifact from the intended manual run. Obtain the run ID and reviewed 40-character commit SHA independently from GitHub. From the repository root run `node scripts/check-staging-expiry-receipt.mjs receipt.json RUN_ID COMMIT_SHA` on the unedited extracted file. A nonzero exit blocks review. The checker accepts only the exact runner serialization. A consistent file alone cannot authenticate its origin or prove live behavior. Check the run attempt, job execution, artifact provenance and timestamp against GitHub and reconcile cleanup separately.

The shared bounded file reader rejects symlinks, directories, pipes, malformed
UTF-8 and files above the byte limit. Extra CLI arguments also block review.
The [December 11 offline regression](evidence/OFFLINE-SECURITY-2026-12-11.md)
confirms these guards and preserves Run 15's blocked result. Synthetic positive
test inputs are not provider evidence and never replace the original receipt.

## A-14 secure follow-up, separate from this workflow

Actual privileged-reviewer qualification requires separate disposable applicant and independent reviewer Auth accounts with private passwords; server-owned APP_OWNER registration tied to genuine profiles through a guarded trusted staging operator step; actual TOTP verification to AAL2; a minimal household/review request fixture; and denial tests for non-owner/AAL1, self-approval and independent-check false. It must never use a synthetic SQL JWT as evidence of an authenticated reviewer, enroll a real user, or expose an admin endpoint. When complete, arrange owner-reviewed cleanup of users, factors, owner assignments, household/review/eligibility fixtures and secrets; never automatically delete accounts or secrets.

**Full A-03/A-14 and payment release remain gated.** The earlier **7/37** hosted-scenario count belongs to the retired environment and is not current V2 qualification. No iPhone build, production database mutation, public release, or subscription charge is part of this preparation.
