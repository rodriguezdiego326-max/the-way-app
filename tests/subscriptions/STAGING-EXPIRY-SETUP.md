# SOLAPATH genuine expired-token qualification — secure operator handoff

**Status: prepared, NOT RUN against live Auth.** Six offline mocked tests passed in [GitHub run 48756153254](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48756153254). A green offline job is not a hosted A-03 PASS.

## Fixed staging-only scope

- Supabase project **solapath-subscription-staging** (ref **ovtkhdsvbkvqjbkujrqw**), function **subscription-staging-api**, JWT verification ON.
- GitHub repository **rodriguezdiego326-max/the-way-app**, branch **codex/ios-subscription-release-integration**.
- [Manual workflow: SOLAPATH staging expired-bearer qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/workflows/staging-expired-token.yml).
- The manual job has a bounded 105-minute timeout and only accepts genuinely issued tokens with a remaining lifetime between two and 90 minutes. Running a long job can consume GitHub Actions minutes. It never automatically deletes a hosted test user.

## Preflight and one disposable account

1. Inspect the **exact staging project** before creating anything. Require zero Auth users, identities, sessions, refresh tokens, MFA factors, profiles, App Owner rows and other synthetic fixtures. Security notification emails must be OFF; Auth Hooks absent; TOTP enabled; SMS disabled. Recheck these settings afresh, because an earlier observation is not proof of current state.
2. Verify the staging function's deployed source/version and JWT gateway, and confirm that all four effective runtime billing flags plus database purchase-binding, premium/feature enforcement and grace switches are OFF. Never alter production token expiration or billing for this test.
3. Open [staging Authentication Users](https://supabase.com/dashboard/project/ovtkhdsvbkvqjbkujrqw/auth/users), select **Add user → Create new user**, check **Auto confirm**, and create **one** confirmed disposable account. Suggested synthetic email: **solapath-qualification-expiry-a03-dec11@example.invalid**. Use a fresh random **20–256-character** password. Do not send an invitation, signup email or OTP, add a phone number, enroll MFA, add a profile/household, or grant an App Owner role. Do not sign in separately.
4. In [GitHub Actions repository secrets](https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions), create temporary encrypted secret **SOLAPATH_STAGING_EXPIRY_CONFIG**. Fill the exact JSON template below with the staging publishable key, actual confirmed synthetic email, its fresh password, and the **real UTC time of the settings inspection**. Enter passwords in GitHub's protected UI only, never in ChatGPT, source code, logs, workflow inputs or screenshots. All four preflight booleans must represent actual observations.

Unfilled template (not a working credential):

```
{
  "projectRef": "ovtkhdsvbkvqjbkujrqw",
  "origin": "https://ovtkhdsvbkvqjbkujrqw.supabase.co",
  "functionSlug": "subscription-staging-api",
  "publishableKey": "REPLACE_WITH_STAGING_SB_PUBLISHABLE_KEY",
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

The runner rejects preflights older than 24 hours, additional fields or accounts, server-side keys and incorrect project identifiers. Do not update the timestamp without reinspecting.

## Dispatch and evaluate the genuine-token test

1. In GitHub Actions open the manual workflow, choose **Run workflow** and select the exact release-integration branch. Enable only **run_staging_expiry=true**. If this is OFF, the manual genuine-auth job is skipped and only offline checks run.
2. The runner checks the exact repository/ref/commit, signs in to Supabase Auth with the disposable password, verifies the genuine issuer, subject, session ID and expiration claim, then confirms both Auth user identity and the staging handler's disabled checkout status while the original access token is still valid.
3. It holds the **unchanged** originally issued access token in ephemeral runner memory, never refreshes it, and after its original expiration tries the Auth user endpoint, staging subscription API and PostgREST self-review endpoint. The requirement is three separate HTTP 401 denials after valid positive controls. No JWT is signed or modified; no Auth Admin, production, Apple or billing endpoint is called.
4. The sanitized artifact is named **staging-real-expired-bearer-{runId}-{attempt}** and contains a single receipt. Require **status passed**, five passing cases, **genuineExpiredBearerQualified true**, **fullA03Qualified false**, and **requiresDashboardUserCleanup true**. These labels represent only the actual manual run, not mocked offline tests.
5. **On every outcome**, use supported staging Auth administration to delete the exact disposable account, then delete the temporary GitHub secret. Independently verify zero user, identity, session, refresh, MFA, profile and App Owner records and all billing switches still OFF. Preserve failures accurately. Never reuse a retired credential or old run's token.

## A-14 secure follow-up, separate from this workflow

Actual privileged-reviewer qualification requires separate disposable applicant and independent reviewer Auth accounts with private passwords; server-owned APP_OWNER registration tied to genuine profiles through a guarded trusted staging operator step; actual TOTP verification to AAL2; a minimal household/review request fixture; and denial tests for non-owner/AAL1, self-approval and independent-check false. It must never use a synthetic SQL JWT as evidence of an authenticated reviewer, enroll a real user, or expose an admin endpoint. When complete, remove both users, factors, owner assignments, household/review/eligibility fixtures and secrets.

**Full A-03/A-14 and payment release remain gated.** The verified complete hosted-scenario count remains **7/37**. No iPhone build, production database mutation, public release, or subscription charge is part of this preparation.
