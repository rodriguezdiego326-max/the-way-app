# SOLAPATH — contained security and staging API milestone

**Completed scope — December 10, 2026 (America/Chicago):** the legacy Build 220 security suite now runs in a contained native environment and passes. The staging API startup failure has been repaired; the deployed version 2 passes all six anonymous HTTP checks. The protected manual Auth workflow is published and reviewed, but genuine sign-in, MFA, and session-revocation qualification have not run.

Build **0.3.1 (281)** remains the installed locked internal build. The owner's focused **5A/5B/5C PASS** reports remain valid within their stated scope. This milestone did not request another native build or change production membership checkout.

## Verified execution identity

| Item | Exact record |
| --- | --- |
| Repository / branch | `rodriguezdiego326-max/the-way-app` / `codex/ios-subscription-release-integration` |
| Implemented and deployed source | `da7e93f8084199e36d91d8825720e94b2e89c579` |
| Source tree | `b95410af524a50af56adb70cbf01e023756db54b` |
| Staging project | `solapath-subscription-staging`, `ovtkhdsvbkvqjbkujrqw` |
| Function | `subscription-staging-api`, version **2**, gateway `verify_jwt=true` |
| Deployed runtime bundle SHA-256 | `1ee277b9f8339dc61cb326f5a8d3ce492479ee1a249ea6803332b7a4137fea91` |
| Frozen Deno dependency lock | `41e12316d7ab856da9598848b6545c8d43b7ceb925c69d7ceda8c97546236fd3` |
| HTTP check completion | December 10, 2026, **12:35 a.m. CT**; exact UTC `2026-12-10T06:35:10.040Z` |

The associated project `tmdozaxdvammarxsxjai` was excluded from this staging execution. The existing sandbox TEST receiver, standalone native diagnostic app, and Apple investigation were not replaced.

## 1. Legacy security conversion — PASS

The original Build 220 patch and assertions remain byte-for-byte unchanged. The replacement selects the actual prerequisite schema and current relevant policies from pinned repository sources, preserves the existing seven-table foundation, and adds ten real tables. It does not replay the migration history.

The contained native runner verifies its internal network and fixed loopback database relay before startup and before/after application SQL. It first requires the original security assertions to reject the unpatched fixture, then applies the original patch and runs those assertions plus actual owner-portal and sermon-deletion RPC fixtures. The fixtures roll back, zero remaining fixture counts are checked, and owned resources are removed before success is recorded.

| Exact-source CI run | Result |
| --- | --- |
| [48485380309](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48485380309), source `c8beb195c38464b12b4196a6eb024705959b9fff` | Security and app-validation **PASS**. The original artifact was downloaded and its outer digest plus all 14 receipt-listed files verified. |
| [48488246424](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48488246424), source `da7e93f8084199e36d91d8825720e94b2e89c579` | Security **PASS**, app-validation **PASS**, manual Auth job **SKIPPED** on push. Security recorded 52/52 offline checks and passed native execution, rollback, and cleanup. |

The canonical [native receipt](BUILD220-CONTAINED-CI-2026-12-10.json) records the original artifact and scope. The later artifact is `16374116333`, 57,230 bytes, GitHub-reported SHA-256 `d62e4f47f233a6700140520f33fa2885ed8738ca503f17d62ab158949622f349`.

This qualifies the recorded native SQL scope. It does not qualify genuine Auth/MFA, full church CRUD, direct-table sermon deletion, or all public-table ACL parity. The historical uncontained replay remains separately disclosed and unqualified; the new pass does not establish what that older run sent externally.

## 2. Staging startup repair — PASS within the anonymous scope

The [first deployment](STAGING-API-V1-DEPLOYMENT-2026-12-10.json) passed static checks but only **2/6** initial HTTP checks. Requests reaching the function returned HTTP 500. Provider logs identified `NotSupported` at `Deno.env.set` before the request handler was registered. Both the [failed probe](STAGING-API-ANONYMOUS-ATTEMPT1-2026-12-10.json) and [runtime error](STAGING-API-STARTUP-FAILURE-2026-12-10.json) are preserved.

The repair uses an immutable read-only configuration adapter. It checks the exact staging origin before any service client is initialized, pins actual/expected URLs to that origin, and returns literal `false` for four release controls. It never changes provider environment variables or persistent project secrets.

The release-host source entrypoint is unchanged. The staging assembler applies an explicitly asserted transformation to its nine environment reads and records input/output hashes. The deployment gate and dependency lock are unchanged. Direct import of the staged candidate retains the same project check and disabled controls.

[CI run 48488246732](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48488246732) passed the entitlement checks, all **30 focused offline guards**, and Deno 2.9.9 typechecking with a frozen lock. Artifact `16374300341` has outer SHA-256 `4648850dc1e012b9f78bdd1de196abd4bbbae3adae19aa83162bae65b2917214`; its inner package has SHA-256 `9efb6007a358f8faa54e1eee07073e83e6f57d010a9b93b87aa14ec20545c4cc`. All 15 receipt-listed files were verified before deploying its 14 manifest inputs.

Provider readback returned 12 reachable runtime files, all identical to their upload inputs. It did not return the unused/type-only `candidate/notification-policy.ts` or build-input `deno.lock`; the frozen lock is CI input evidence, not a claimed provider readback.

### Actual version 2 HTTP results

| Check | Observed result |
| --- | --- |
| No credentials | **401 — PASS** |
| Publishable API key without a user token | Handler `unauthorized`, **401 — PASS** |
| Malformed bearer | **401 — PASS** |
| Signed legacy anonymous key used as bearer | Handler `unauthorized`, **401 — PASS** |
| GET with a valid anonymous key | Handler `method_not_allowed`, **405 — PASS** |
| OPTIONS with a valid anonymous key | Empty **204 — PASS** |

The [probe record](STAGING-API-ANONYMOUS-2026-12-10.json) preserves the response layers and exact scope. The [version 2 deployment receipt](STAGING-API-V2-DEPLOYMENT-2026-12-10.json) connects source, CI artifact, transformation, deployment, and readback.

These checks establish startup and anonymous boundaries. They do not establish a valid user's disabled-status response, MFA, retained-session denial, or paid behavior. The candidate's existing `family_revoke` exception remains; the API is not globally read-only.

## 3. Protected genuine Auth route — ready, not executed

The existing registered validation workflow now includes a default-false manual input and an independent job gated to the exact repository, release branch, manual event, and explicit opt-in. Automatic pushes and pull requests cannot enter it. The original security and app-validation job bodies are unchanged.

The fixed-purpose runner accepts one encrypted GitHub repository secret, `SOLAPATH_STAGING_AUTH_CONFIG`, and runs only ordinary-account **baseline → TOTP → sign-out**. It pins the harness hash, requires fresh operator-observed no-delivery prerequisites, writes protected temporary files outside checkout, and uploads only reconstructed sanitized JSON. Local cleanup runs both in the runner and an always-run workflow step.

No secret has been configured, no real Auth phase has executed, and no synthetic user has been created. The next required input is a disposable ordinary account created through staging Dashboard's auto-confirming Create new user form, followed by user-entered encrypted test configuration. The [runbook](../STAGING-AUTH-RUNBOOK.md) gives the exact procedure.

Creating a new password requires manual credential entry under the browser's credential-handling rules. No password belongs in chat. After an actual run, the disposable user and MFA factor must be deleted through the Dashboard and cleanup verified; removing runner files or signing out does not establish remote deletion.

## 4. Final state and remaining release gates

[Post-probe inventory](STAGING-API-FINAL-INVENTORY-2026-12-10.json) confirms:

- **23/23** application tables have RLS.
- Billing, feature enforcement, and grace remain **OFF**.
- Auth users, sessions, MFA factors, profiles, and administrators are **zero**.
- Exactly one staging API function is deployed; notification and worker entrypoints are absent.
- Temporary anonymous-key configuration and its private directory were removed.
- No service key was retrieved and no Apple request, production deployment, payment activation, or native build was requested.

All **37 full hosted scenario rows remain unqualified**. Complete real Auth/session/MFA coverage, application deletion/export and recovery, enabled policy and Family behavior, content rights, and genuine Apple purchase/notification lifecycle evidence retain their separate requirements. Apple's existing reports remain part of that investigation; this milestone does not establish an Apple resolution or require duplicate submission.
