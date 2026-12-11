# Hosted staging session-pairing and ban qualification — December 11, 2026

**Disposition: PASS for bounded session-pairing, ban and unaffected-peer checks, with hosted fixture cleanup verified. NOT a full A-03, Stage A, or release qualification.** The seven previously closed rows of the 37-scenario matrix remain seven; this receipt adds case-level evidence, not a new complete scenario PASS.

## Source and target

- Isolated target: Supabase project `ovtkhdsvbkvqjbkujrqw` (`solapath-subscription-staging`), **not production**.
- Staging Edge Function: `subscription-staging-api`, deployed version 2, `verify_jwt=true`, provider-returned `ezbr_sha256=1ee277b9f8339dc61cb326f5a8d3ce492479ee1a249ea6803332b7a4137fea91` (independently read from the provider on December 11; the workflow itself did not attest this digest).
- Reviewed runner source/workflow commit: `370492216cbc113b13c598b44819207275a68044`.
- [GitHub Actions Run #168](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48750230619): workflow dispatch, run ID `48750230619`, attempt 1, job `manual-staging-session-boundaries`, **SUCCESS**. `app-validation` and `isolated-security` also succeeded; the other manual Auth/reset jobs were skipped.
- Sanitized workflow artifact: `staging-session-boundaries-sanitized-48750230619-1`, artifact ID `16502867515`, ZIP SHA-256 `eee87eae6f764bf7d843ff76b147024dc0dbcf442727e7b7bcff85a58da478af`. The artifact contains only `readiness.json`, `preparation.json`, `ban.json` and `cleanup.json`; the source evidence was inspected in the execution session and contains no password, bearer, refresh token, email address, or user UUID.

## Preparation and genuine session pairing

- Both ordinary synthetic users were created beforehand via supported staging Auth controls, independently confirmed, without profiles, admin, household or MFA fixtures.
- `preparation.json`: account A and account B each passed baseline **23/23**, signout **4/4**, and fresh prepare-ban **2/2** checks; all six phase sets passed. The new retained sessions belonged only to these two accounts.
- `readiness.json`: status `awaiting_operator`, `ordinarySessionCount=2`, `positiveCandidateControlsPassed=true`. Preparation started `2026-12-11T09:02:15.121Z`, completed `2026-12-11T09:02:23.693Z`; fixed deadline `2026-12-11T09:12:23.693Z`.
- The reviewed `staging-session-pairing.sql` was executed as a read-only transaction through the explicitly selected staging project, with the two exact test-account aliases and readiness timestamps, and ended with `ROLLBACK`. Its result at `2026-12-11T09:02:56.059654Z` was A/A **true**, B/B **true**, A/B **false**, B/A **false**, with exactly two Auth users and two fresh Auth sessions. This pairing is independent SQL evidence; `pairingVerifiedByWorkflow=false` accurately remains in the runner artifact.

## Bounded ban and retained-peer result

- The app owner applied a temporary one-hour staging Auth ban to disposable account A, leaving B unbanned; the database independently reported A's `banned_until` and B's lack of a ban. No production account was affected.
- `ban.json`: completed at `2026-12-11T09:06:12.793Z`, before the deadline; `status=passed`, **4/4**:
  1. Retained banned-A bearer -> handler HTTP 401, `unauthorized`.
  2. Banned-A active-session RPC -> PostgREST HTTP 403, SQLSTATE `42501`.
  3. New password sign-in for A -> Auth HTTP 400, `user_banned`.
  4. Retained unbanned-B bearer -> handler HTTP 200, `disabled`.
- `cleanup.json`: `status=cleaned`, `privateFilesRemoved=true` at `2026-12-11T09:06:12.911Z`. This records **runner-local** private state removal, not hosted user deletion.

## Independent hosted fixture cleanup and release controls

- After the workflow, an explicitly bounded SQL transaction deleted only the two exact previously confirmed synthetic Auth users from the isolated staging project. The transaction required precisely two users/identities/sessions/refresh tokens and zero MFA, profile, administrator, household, eligibility, and storage fixtures; deletion committed only after a complete zero-count cascade check. This was a database-side deletion, **not the Dashboard-user-delete path recommended by the runbook**; that procedural distinction is retained.
- A fresh independent Supabase read at `2026-12-11T09:15:25.080163Z` verified **zero** users, identities, sessions, refresh tokens, MFA factors, profiles, app admins, family profiles/memberships/members/invitations, candidate Family seats/eligibility/review requests, and storage objects.
- `purchase_binding_config.enabled=false`, `feature_enforcement_config.enabled=false`, `grace_config.enabled=false`, and `billing_release_enabled()=false` remain verified. No staging function or billing control was redeployed or enabled for this cleanup.
- The app owner confirmed removing repository secret `SOLAPATH_STAGING_SESSION_CONFIG`. The available GitHub connector cannot inspect repository secrets, so this is an **owner confirmation**, not an independent secret-inventory read.

## Strict qualification limits and next gate

- The run itself explicitly sets `fullA03Qualified=false`, `fullStageAQualified=false`, `appleLifecycleQualified=false`, and `deployedHostDigestVerifiedByWorkflow=false`. Preserve those limits. Completed ban/cross-pair checks add to previous signout and deletion evidence but do not automatically close A-03.
- A-03 genuine expired-token behavior and A-14 real App Owner authorization still require separately scoped proof. Do not fabricate expired JWTs, give an ordinary user App Owner privileges, or reuse deleted test credentials.
- Stage B's positive entitlement, paid Family lifecycle and quota tests remain blocked by isolated-activation design; Stage C still needs genuine Apple Sandbox purchase/restore and verified server notification evidence. No public subscription release approval or production checkout activation was granted.
- Original internal Build 281 and separate staging Build 285 device checks retain their own scope; this runner did **not** create or validate another signed iPhone build.
