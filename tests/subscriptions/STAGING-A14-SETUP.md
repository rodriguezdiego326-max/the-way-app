# Controlled Staging V2 A-14 qualification

**A-14 PASS for the defined role/MFA scenario, including completed cleanup:**
Run 16's 30 original cases, ZIP digest and independent inventories passed.
Both disposable users and all 21 checked resource counts are zero, the A-14
secret is absent, and the separate Auth secret and staging project remain.
Full Stage A and production release remain blocked. See the
[final qualification](evidence/A14-CLOSURE-2026-12-11.md).

Project: `axlfbhiedcrefyffmfvs` (SOLAPATH Staging V2). Branch: `codex/staging-v2-security`.
The owner approved one A-14 run at `68f53184f130a122d7ffdceb47a8a69cf4f00c21`;
Run 16 consumed that approval. Do not dispatch or rerun this workflow again.
The setup instructions below preserve the reviewed procedure, not authorization
for another run. Never dispatch or merge the integration branch to start this test.

## Prepared identities and scope

The owner created these confirmed Auth users through the supported dashboard:

| Alias | Disposable account | Server-owned role |
| --- | --- | --- |
| Applicant | `solapath-qualification-v2-a14-applicant-dec11@example.invalid` | Ordinary; no admin registry row |
| Reviewer | `solapath-qualification-v2-a14-reviewer-dec11@example.invalid` | One active `APP_OWNER` row |

The reviewed [fixture SQL](staging-a14-prepare.sql) created one synthetic profile,
household and OWNER household membership for each. It did not modify Auth users,
passwords, sessions or MFA factors. Do not rerun it: existing fixtures cause an
atomic rejection. Memory and AI processing consent are false.

The reviewer also requests review for their own household. This provides a real
self-approval case after the App Owner and AAL2 guards have passed, independently
of reviewing the ordinary applicant. The run creates two pending requests and
two verified TOTP factors, then signs out both local sessions. It does not delete
accounts, factors or secrets. These are temporary staging fixtures.

## Private credential handoff

Create the repository **Actions secret** `SOLAPATH_STAGING_A14_CONFIG` using
[GitHub's secret form](https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions/new).
Paste the JSON below into the secret value and replace only the two password
placeholders with the distinct existing passwords (20–256 characters). Enter
passwords only in GitHub's private form; do not send them in chat, commit them,
or put them in workflow inputs. Escape JSON quotes/backslashes if present.

```json
{
  "projectRef": "axlfbhiedcrefyffmfvs",
  "preflight": {
    "checkedAt": "2026-12-12T01:40:18.258Z",
    "securityNotificationsOff": true,
    "authHooksAbsent": true,
    "totpEnabled": true,
    "smsDisabled": true
  },
  "accounts": {
    "applicant": {
      "email": "solapath-qualification-v2-a14-applicant-dec11@example.invalid",
      "password": "REPLACE_WITH_APPLICANT_PASSWORD"
    },
    "reviewer": {
      "email": "solapath-qualification-v2-a14-reviewer-dec11@example.invalid",
      "password": "REPLACE_WITH_REVIEWER_PASSWORD"
    }
  }
}
```

The dashboard preflight above was actually inspected: all seven security email
notifications OFF, no Auth Hooks, TOTP enabled, SMS MFA/Phone disabled, email
provider enabled and the AAL1 duration limit enabled. These settings were read,
not changed. The runner rejects preflight older than 24 hours. Reinspect settings
before updating an expired timestamp; never merely change the date to bypass it.
The fixed public publishable key is already pinned in source. No privileged key
is needed. Do not sign in to these users or enroll factors before qualification.

## One separately approved dispatch

After owner approval of the exact remote commit, use existing workflow
`staging-expired-token.yml`, ref `codex/staging-v2-security`, with inputs:

| Input | Value |
| --- | --- |
| `run_staging_expiry` | `false` |
| `run_staging_a14` | `true` |
| `a14_reviewed_sha` | Exact approved 40-character commit SHA |

Verify the branch still points to that SHA, no other staging Auth qualification
is active, the secret exists, and the [read-only inventory](staging-a14-inventory.sql)
still matches the prepared baseline. The job rejects another repository/branch,
commit mismatch, simultaneous expiry, or run attempt other than 1. Both live
jobs share one non-cancelling concurrency group. A new attempt requires review
and new explicit approval; do not use Re-run jobs or create an automated retry.

The native Node runner allows only password sign-in, user identity verification,
disabled subscription status, TOTP enrollment/challenge/verification, the bounded
review RPCs, and local sign-out against the fixed staging origin. It retains the
original AAL1 bearer to recheck MFA denial after AAL2 verification. It makes no
refresh, Auth Admin, signup/invite, email/SMS, checkout, purchase or production
request. Existing reviewed server functions still perform their internal
privileged checks; this is not a claim that all server internals are unprivileged.

## Evidence required after the run

1. Check the workflow source SHA and attempt. Download only its sanitized
   `staging-a14-boundaries-<runId>-1` receipt, record its digest, and execute:
   `node scripts/check-staging-a14-receipt.mjs receipt.json <runId> <approvedSHA>`.
   Every one of the 30 named cases must pass with its specific HTTP/code/boolean
   outcome. Generic 403 responses, missing cases or unexpected success fail.
   Use the original extracted regular file, not a symlink or reformatted copy.
   The hardened checker rejects duplicate JSON fields, invalid UTF-8, oversized
   files, noncanonical timestamps and reordered cases. It prints only fixed
   diagnostics on rejection. The [offline validation record](evidence/OFFLINE-SECURITY-2026-12-11.md)
   confirms the original Run 16 receipt still passes its client-boundary check;
   artifact origin, inventory and cleanup remain separate requirements.
2. Independently execute [staging-a14-inventory.sql](staging-a14-inventory.sql)
   through the trusted operator connection, explicitly selecting V2. Expect two
   confirmed active users; one private profile/household/owned membership each;
   no applicant admin row; exactly one active reviewer APP_OWNER; one verified
   TOTP factor per account; two own pending requests with null reviewer/time;
   zero sessions/unrevoked refresh tokens, review audits, eligibility and seats;
   and all four release controls false. Compare with the prepared baseline.
3. Review exact behavior, source and independent inventory together. A green job
   returns only `client_checks_passed_pending_inventory`; `fullA14Qualified`,
   `fullStageAQualified`, `productionReleaseReady` and `cleanupVerified` remain
   false. Record the eventual A-14 decision separately, with scope and evidence.
   Any missing/failed check keeps the qualification blocked.

Safe independent negative checks continue after another negative check fails;
failed identity, role, membership, MFA or disabled-status prerequisites stop
dependent work. Cleanup attempts local sign-out of verified sessions even after
failure. No raw provider error, password, bearer, refresh token, TOTP secret,
email, account UUID or membership UUID is written to the receipt or logs.
Receipts are created with mode 0600 outside checkout; artifacts expire in 7 days.

## Owner-controlled cleanup and remaining gates

The [reviewed cleanup transaction and 147-test validation](STAGING-A14-CLEANUP.md)
were followed by the approved seven-row application cleanup, then owner-controlled
Auth-account and secret removal. [Final independent verification](evidence/A14-CLOSURE-2026-12-11.md)
confirms both users absent and all 21 resource counts zero, including profiles,
identities, sessions, tokens, factors/challenges and application fixtures.
`SOLAPATH_STAGING_A14_CONFIG` is absent. All four release controls remain false.

Cleanup is complete; do not rerun its transaction or recreate credentials.
Preserve the evidence, staging project and separate `SOLAPATH_STAGING_AUTH_CONFIG`
secret. No further account or secret removal is part of this A-14 milestone.

`SOLAPATH_STAGING_EXPIRY_CONFIG` was independently observed absent during this
handoff. The previous V2 expiry user was absent from that historical inventory,
which then contained only the two A-14 users; the final V2 count is now zero.
The original staging project was deleted
by the owner earlier; it is not a cleanup target.

A-03 remains blocked on Run 15's missing expiration-specific Edge reason; the
Supabase inquiry is submitted and awaiting a response. This A-14 run does not
resolve it. Full current-V2 Stage A, native staging tests, Apple StoreKit recovery
and membership release gates remain separate. The retired project's 7/37 count
is historical and cannot qualify the rebuilt environment.
