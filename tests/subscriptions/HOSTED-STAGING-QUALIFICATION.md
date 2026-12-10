# SOLAPATH hosted staging qualification packet

**Status: prepared for review; no hosted execution recorded. A fresh project is proposed but not created; its reference, operator, approved budget, and execution window are TBD. All release controls remain OFF.**

This is the next qualification packet after the owner reported Build 281 installed and checks 5A/5B/5C PASS. Those results close the focused offline-recovery milestone; they do not validate hosted billing, Auth lifecycles, or Apple purchases. The controlling records remain [RELEASE-GATES.md](RELEASE-GATES.md), [RELEASE-INTEGRATION.md](RELEASE-INTEGRATION.md), and [BUILD-281-VALIDATION.md](BUILD-281-VALIDATION.md).

Preparing this document does not create an environment, apply SQL, deploy a function, execute a test, change configuration, send a notification or email, start a worker, or authorize expenditure. Every scenario below starts **NOT RUN**. A scenario with an unmet prerequisite is **BLOCKED**, never an inferred pass.

## 1. Recommended execution boundary

Run the first hosted qualification stage against a separately verified, disposable nonproduction destination using the **unchanged candidate adapters with their gates OFF**. This can establish real Auth/session checks, gateway handling, service-only grants, default-preservation behavior, limited authenticated management paths, and synthetic database backup/deletion recovery. It cannot establish successful subscription claims, paid Family allocation, enabled quotas, or Apple lifecycle behavior.

The synthetic Stage A actions are part of the intended qualification work once the isolated bootstrap, execution safeguards, and destination/cost prerequisites are met; they do not require a new user authorization for each row. The proposed billable project still requires cost approval. Creating that project is a separate first action and must not automatically apply SQL, deploy functions, or start scenarios before the prerequisites are satisfied.

| Stage | Useful evidence | Current execution constraint |
| --- | --- | --- |
| A — disabled controls and recovery | Exact hosted adapter negative/disabled responses; real Auth/session lifecycle; public/private database boundaries; existing household and free-data permissions; synthetic deletion and ledger recovery | Requires the isolated destination, reviewed deployment/fixture package, protected credentials, operator, budget, and recovery plan. No production approval flag is needed. |
| B — enabled policy and household lifecycle | Real-session Family allocation, quotas, downgrade, lease/retry behavior, and optional commercial restrictions under explicitly isolated test state | **BLOCKED by configuration/design work.** The current runtime and several database bridges use the production release switch. Do not turn that switch or production approval flags on to make a test pass. |
| C — genuine Apple Sandbox lifecycle | Verified purchase/restore/notification, trial and renewal, refund/revocation, durable acknowledgement before native finish | **BLOCKED independently.** Requires genuine Apple evidence, a separately controlled Sandbox client, and environment-safe policy/storage integration. Build 281 checkout stays locked. |

Database-only synthetic observations in Stage A test storage and recovery. They are not Apple receipts, verified purchases, paid customers, or a successful hosted claim. Never fabricate signed Apple events or label seeded data as purchase evidence.

### Controls that must stay OFF

Record names and effective booleans, not secret values. For the candidate destination and any referenced live environment, preserve:

- `SOLAPATH_BILLING_RELEASE_APPROVED=false` and `SOLAPATH_PRODUCTION_BILLING_ENABLED=false`.
- `SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED=false` and `SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED=false`.
- `billing_candidate.purchase_binding_config.enabled=false`, `feature_enforcement_config.enabled=false`, and `grace_config.enabled=false`.
- The separate `library_rights_config.enabled=false`, if that optional module is explicitly included; real clearance registers remain empty.
- Both native production and internal checkout compile flags false; no new Apple production receiver registration, public distribution, or worker schedule.

These are the existing boundaries in [release integration](RELEASE-INTEGRATION.md#configuration-boundaries). A missing environment variable is not a substitute for recording the intended OFF configuration. Never set a production approval flag true merely to obtain positive test coverage.

## 2. Fill the execution record before connecting

| Field | Required record; current value |
| --- | --- |
| Qualification run ID and window | **TBD**; include UTC start/end for each scenario and the operator's local time zone. |
| Source commit | Prepared artifacts: `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4`. Pin this or record a new exact execution commit. Build 281's app source is separately `9f02905aa6150486e2f3b1a9fa34a1abca7763d6`. |
| Dependency and artifact identities | [Prepared package](evidence/SOLAPATH_Staging_Qualification_Package_2026-12-09.zip): 16 emitted host files, 14-module main SQL candidate, and separate Library material. Main `candidate.sql` SHA-256: `d550644492cf86bfadc2c8235c1c9eaeb19b0d1143ed433bf6c46ac30e72465c`. Use the package's lock/host/SQL/recovery/Library digests; generated hosted migration identity remains TBD. |
| Target project and canonical origin | Proposed fresh `solapath-subscription-staging`, existing SOLAPATH organization `ysgzspnedawcbcedznvq`, region `ca-central-1`. **Not created or approved for execution.** The new project reference, canonical origin, explicit nonproduction designation, and empty/synthetic-only verification remain TBD. |
| Excluded destination | The associated project `tmdozaxdvammarxsxjai` is **not an approved staging target**. The connected inventory found no separately verified target; lack of visibility does not prove none exists elsewhere. |
| Function and client mapping | **TBD** exact user API, notification, worker, existing Ask, and deletion URLs; code/version digest and gateway setting for each. Record any staging web/client build's backend binding. Do not redirect the installed locked client or assume it points to staging. |
| Operator and independent reviewer | **TBD** named responsible operator, reviewer of isolation/configuration, and owner of the recovery decision. Use synthetic accounts for app roles; the real operator is not a deletion fixture. |
| Budget and expiry | Connected live cost quote: fresh project **$10 monthly**; branch alternative **$0.01344/hour**, in the Pro organization. These are quoted infrastructure amounts, not an approved expenditure or a complete usage cap. No creation/cost approval recorded. Record the approved limit, expiry/teardown, alerts, and stop owner. Provider-generated content, email/SMS/APNs, and Apple calls are excluded from Stage A unless separately included. |
| Backup and restore destination | **TBD** synthetic-only snapshot/dump method, encryption/access, integrity manifest, and retention/disposal date. Prefer a distinct empty disposable **local** restore target with the reviewed bootstrap and egress isolation. The one-project proposal does not authorize a second paid restore project; any other destination must already be within an approved scope or receive separate cost approval. Confirm restoration is available before destructive scenarios. |
| Secret handling | Protected operator configuration only. No bearer JWTs, service credentials, MFA seeds, Apple private keys, worker secrets, raw signed receipts, or account identifiers in the repository or public CI logs. |
| Evidence destination | **TBD** restricted raw evidence and sanitized report locations. Store aliases, counts, hashes, request IDs, and conclusions in the shareable report; keep the alias-to-UUID map restricted. |
| Execution scope and prerequisites | Stage A synthetic scenarios are within the intended qualification once the isolated prerequisites and cost approval are satisfied; record ready versus technically blocked rows without requesting arbitrary per-row authorization. Project creation alone does not auto-apply SQL or begin execution. Stage B/C remain blocked by their additional design/evidence requirements. |

### Package and replay prerequisites

1. Pin the exact source and dependency lock. Use the [host assembler](../../scripts/assemble-subscription-release-host.mjs) and [database assembler](../../scripts/assemble-subscription-release-db.mjs) to prepare artifacts outside the checkout. The database assembler emits a manifest; the host assembler emits files but **does not itself emit a digest manifest**, so the preparation package must inventory and hash those files separately.
2. Exact-source [CI run 48459024440, job 148854370933, step 10](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48459024440/job/148854370933#step:10:1) successfully assembled and typechecked the three entrypoints with Deno 2.9.9 and Node 22.23.5. Deno is not installed in the local preparation environment; this is CI evidence, not a claimed local Deno run. Any changed execution package needs matching validation.
3. **Do not replay the entire migration history in staging, locally, or in CI for this bootstrap.** First prepare a hashed allowlist of the actual required schema, RLS, and helper definitions, preserving their dependencies and behavior while excluding unrelated outbound/scheduler migration families. Dry-run that reviewed bootstrap in a fresh disposable local environment under verified egress isolation before any hosted application. Then review/generate the hosted candidate migration with deployment tooling and preserve the exact [14-module order](RELEASE-INTEGRATION.md#assemble-the-database-candidate). The safe prerequisite bootstrap is not yet completed. Do not substitute `family-seats.sql` or permissive fixture policies for real memberships/resource authorization.
4. The main assembly does **not** include [direct-library-rights.sql](release-host/direct-library-rights.sql). Record either `excluded` or its separate reviewed migration/digest. Its inclusion is not a rights approval.
5. Compare deployed schema/functions/grants to the package and record migration-ledger agreement. Confirm PostgREST schema-cache readiness with a real harmless HTTP request before interpreting missing-function/column errors as policy failures. Do not blindly retry failed writes.
6. Confirm separate Auth users, signing/secrets, storage, mail sink, and external-service configuration. Do not copy production users, sessions, receipts, content, or backups into staging. Leave Apple API credentials absent for Stage A; the disabled paths should not instantiate the Apple adapter. Block accidental production endpoints and external sends in the execution environment.
7. The user API needs real bearer validation plus the server session bridge. The notification entrypoint has an Apple-signature boundary rather than a Supabase user JWT; the worker uses its separate protected secret. Review the actual gateway settings for these distinct paths. Do not expose the service role or worker secret to a test client. Sources: [index.ts](release-host/index.ts), [session.sql](release-host/session.sql), [notifications.ts](release-host/notifications.ts), [worker.ts](release-host/worker.ts).

The [isolated database workflow](../../.github/workflows/subscription-release-isolated-db.yml) records historical local functional/recovery results, but its full migration replay also installs the outbound wiring below in local/CI environments, and the workflow has no egress guard. It is **not an approved safe bootstrap** and must not be retriggered until the migration allowlist and egress isolation are reviewed. Its full replay, container reset, local fixture JWT settings, and local credentials must not be copied into hosted execution. In hosted scenarios create genuine synthetic Auth users/sessions with supported Auth operations; `set_config` impersonation is not real-session evidence.

### Bootstrap blocker: tracked outbound wiring

A bounded source audit identified live-project destinations in six migrations. The new project being empty and having different credentials is not enough to make full replay safe: some migrations create new local Vault/signing material and immediately install executable schedules/triggers. This finding establishes possible outbound attempts, not successful live delivery.

| Migration family | Concrete replay hazard |
| --- | --- |
| [Build 134 cleanup](../../supabase/migrations/20261108155423_build134_transcription_temp_audio_cleanup.sql) and [signed cleanup switch](../../supabase/migrations/20261203232137_switch_sermon_cleanup_to_signed_tickets.sql) | Creates a cleanup secret and hourly `sermon-transcription-temp-cleanup` job calling the live project; later migration requires that job with `SELECT INTO STRICT` and rewrites it to a signed helper still targeting live. No rollout guard protects that call. |
| [Build 154 activity push](../../supabase/migrations/20261116015909_build154_activity_push_dispatch.sql) and [signed push switch](../../supabase/migrations/20261203225223_switch_push_dispatchers_to_signed_tickets.sql) | Installs an activity-notification insert trigger and retains a live push URL without a mode guard. The same switch's reminder dispatcher has a distinct `test_only`/`production` guard; do not generalize it to activity pushes. |
| [Signed welcome scheduler](../../supabase/migrations/20261203214756_welcome_email_signed_scheduler.sql) and [minute schedule](../../supabase/migrations/20261203220727_welcome_email_minute_schedule.sql) | Installs a minute job targeting live; dispatch additionally requires production mode, pending work, and its Vault credential. Default disabled state is relevant but does not remove the executable wiring. |

The 14 candidate modules themselves contain no net/cron/Vault/HTTP wiring. Their real prerequisites include Supabase Auth users/sessions, profiles, `family_account_memberships`, `family_members`, `family_walks`, the private schema, and current `is_family_account_member`, `require_app_owner`, `get_app_admin_role`, and related policy/dependency definitions. The [prerequisite assessment](evidence/STAGING-PREREQUISITE-ASSESSMENT-2026-12-09.md) records concrete source-selection boundaries, the six outbound migration hashes, and the unresolved schema/lifecycle dependency closure. It is not an executable bootstrap. Hash and review the minimal real prerequisite closure; never remove access policies or use permissive stubs to make installation succeed. Preflight the resulting bootstrap for live-project references and executable network/scheduling entrypoints. **Project creation, if approved, must not automatically apply any migrations.** Hosted application remains blocked until the safe bootstrap and local dry-run have evidence.

## 3. Synthetic account and data manifest

Create fixture accounts only after the destination is approved, using a controlled non-delivering email setup or supported administrative creation without external mail. Do not create accounts with real user addresses. Store UUIDs, MFA details, session references, and credentials outside this document.

| Alias | Purpose and state |
| --- | --- |
| `FREE_A`, `FREE_B` | Distinct ordinary accounts. Each owns recognizable synthetic notes/prayers; neither can see the other's private data. |
| `PLUS_A` | Ordinary account reserved for later verified/explicitly labeled synthetic Plus scenarios. The alias alone grants no entitlement. |
| `FAMILY_OWNER_A`, `FAMILY_ADULT_A` | Actual `OWNER` and `ADULT` memberships of synthetic household `HOUSEHOLD_A`, established through the existing family workflow. Adult roles are not eligibility evidence. |
| `FAMILY_OWNER_B`, `FAMILY_ADULT_B` | Separate household `HOUSEHOLD_B` for cross-household denial. Do not bypass the existing household capacity/membership rules to create extra adults. |
| `COMPLIMENTARY_A`, `TRANSLATION_ONLY_A` | Separately scoped synthetic grants, if explicitly included in fixture setup. A personal subscription grant must not become Family or church-translation permission. |
| `REVIEWER_A`, `REVIEWER_B` | Distinct synthetic App Owner reviewers with real AAL1 and AAL2 sessions. App Owner and household `OWNER` are different roles. An applicant never approves their own eligibility. |
| `REVOKE_A`, `BAN_A`, `DELETE_A` | Dedicated accounts for session revocation, ban/expiry, and deletion. Recreate fresh fixtures when necessary; never reuse the primary account. |
| `DELETE_FAMILY_OWNER`, `DELETE_FAMILY_ADULT` | Dedicated deletion household copies to check successor ownership, retained shared records, and cascading subscription-seat records. |

For every fixture record, retain a run-specific alias and a before/after fingerprint. Seed only minimal synthetic text and empty/nonpersonal media. Inventory pre-existing free data, household membership IDs, pending requests, usage counters, and synthetic lineage/transaction IDs separately. Membership deletion and rejoin must create a new membership incarnation; an old seat must not be silently attached to the new one.

The Stage A adult-attestation table remains empty. Positive approval/seat cases belong to Stage B and require a reviewed synthetic procedure as well as an eventual real independent eligibility process. Do not collect birth dates or identity scans for these technical tests. Sources: [family memberships](release-host/family-memberships.sql), [adult review and new-content policies](release-host/feature-adult-review.sql), [actual household migration](../../supabase/migrations/20261115193033_build148_shared_family_accounts.sql).

## 4. Stage A: executable scenarios after isolated prerequisites are met

All expected HTTP responses below describe the **candidate handler** after the gateway admits the request. Record whether rejection came from the gateway, Auth, handler, or database. A gateway 401 that never reaches the function cannot prove the handler's active-session check. Missing functions, stale schema cache, and network failures are not successful authorization denials.

### A1. Authenticated API, gateway, and disabled behavior

Use the deployed URL mapped to [authenticated-subscription-api.ts](authenticated-subscription-api.ts) and the exact [host adapter](release-host/index.ts). Keep real session tokens in protected request configuration.

| ID | Request/setup | Expected result and evidence |
| --- | --- | --- |
| A-01 | `OPTIONS`; non-POST request with required gateway credentials; POST without bearer; invalid/expired bearer | Handler OPTIONS 204, unsupported method 405, missing/unverified bearer 401. Capture gateway/handler attribution, CORS behavior, and no ledger/queue changes. |
| A-02 | Valid synthetic session; POST `{"action":"status"}` | 200 `{"status":"disabled","checkoutEnabled":false}`. No plan or checkout-enabled result; no Apple call or purchase write. Missing Apple API secrets must not break this disabled response. |
| A-03 | Same status request after genuine session revocation; separate banned/deleted-account cases; wrong-account session pairing in a trusted bridge check | No usable account access. The current adapter returns null when `auth.getUser` returns an error or no valid user, or the active-session check returns false; the handler maps null to 401. Only a thrown authentication/session-bridge exception maps to 503 `unavailable`. An Auth service/transport failure returned as an error object can therefore produce 401; do not classify every 401 as invalid credentials or every outage as 503. Record the layer, verified Auth state, and bridge result. |
| A-04 | Valid session with wrong content type; invalid JSON; body over 67,584 bytes; extra account/plan fields; malformed claim proof | Respectively 415, 400, 413, and 400 for strict action-shape violations. No Apple or storage work. Extra `actorId` in a Family action is invalid. These are negative-input checks, not a signed-claim attempt. |
| A-05 | Valid session; `family_list`, well-formed `family_invite`, and well-formed `family_accept` using fixture UUIDs | 403 `{"status":"disabled"}` with all gates OFF. No seat allocated/accepted. Listing is also gated in the current handler; do not expect a successful list here. |
| A-06 | Valid session; `family_revoke` for a nonexistent or unrelated synthetic invitation | Handler allows the revocation path while billing is disabled, returns 200 with `status:"ok"` and `result:false`; it must not alter another actor's seat. For an explicitly operator-seeded pending seat, purchaser/recipient revocation returns `true`, then replay returns `false`. Label that seat a DB fixture, not a successful API invitation. |
| A-07 | Call service-only `billing_check_active_session`, `billing_bind_purchase`, `billing_reserve_ask`, Family-seat, notification, and refresh RPCs using ordinary/anonymous API credentials | Denied; no direct reads/writes of the private `billing_candidate` schema. Record HTTP/SQLSTATE evidence and compare grants, not just whether a convenience UI hides the operation. |
| A-08 | Operator-only service bridge with gates OFF: release/status, reserve, enqueue/claim, record-notification | `billing_release_enabled=false`; public purchaser bridge returns null; `billing_reserve_ask='disabled'`; enqueue 0; claim sets empty; notification record `'unknown'`. No positive entitlement/queue delta. Direct private helpers are different interfaces and must not be mistaken for these guarded bridges. |

The current status action reports the purchaser plan only when enabled. It is not a complete feature-access decision for complimentary, App Owner, or accepted shared-seat users. Reference [API tests](authenticated-subscription-api.test.mjs) and [integration tests](release-host-integration.test.mjs); their mock authentication and fixture-enabled positive branches are local evidence, not hosted results.

#### Protected request template

The operator supplies the approved `STAGING_API_URL`, restricted output directory, and a mode-0600 curl configuration containing only that synthetic user's headers. Do not print that configuration, put tokens in command history, enable shell tracing, or use a service credential for an ordinary-user case. Verify URL/project identity against the approved record before invoking this template. It has **not** been executed by this preparation.

```sh
set -eu
: "${STAGING_API_URL:?approved isolated function URL required}"
: "${STAGING_USER_CURL_CONFIG:?protected synthetic-user request configuration required}"
: "${STAGING_EVIDENCE_DIR:?restricted evidence directory required}"
curl --config "$STAGING_USER_CURL_CONFIG" \
  --request POST --url "$STAGING_API_URL" \
  --header 'Content-Type: application/json' \
  --data-binary '{"action":"status"}' \
  --output "$STAGING_EVIDENCE_DIR/A-02-response.json" \
  --write-out '%{http_code}\n'
```

Use recorded fixture UUIDs to construct Family request bodies; the allowed shapes are `{"action":"family_list"}`, `{"action":"family_invite","familyId":"<household UUID>","recipientId":"<account UUID>"}`, `{"action":"family_accept","invitationId":"<invitation UUID>"}`, and `{"action":"family_revoke","invitationId":"<invitation UUID>"}`. Replace the UUID placeholders from the restricted manifest before sending. There is no client-supplied actor field. Do not manufacture an Apple JWS to obtain a claim-path pass.

### A2. Notification and worker entrypoints

| ID | Request/setup | Expected result and evidence |
| --- | --- | --- |
| A-09 | Notification endpoint: unsupported method; wrong content type; declared oversized body; normal JSON POST while disabled | Handler 405, 415, 413, or 503 respectively. The disabled normal POST is not an Apple TEST delivery and must not create a receipt or inbox event. The current handler checks the disabled gate before decoding the body. |
| A-10 | Worker endpoint: unsupported method; absent/wrong worker secret; correct protected worker secret while disabled | Handler 405; 401 `unauthorized`; 503 `{"status":"disabled"}`. No claimed lease, refresh enqueue, Apple request, or scheduler creation. The secret must be independent of app/user credentials and at least 32 characters as required by the implementation. |
| A-11 | Temporarily unavailable staging Auth lookup or active-session RPC using a reviewed, bounded failure mechanism | No success acknowledgement or plan grant. Record the exact failure layer and response: a returned `getUser` error becomes handler 401; a thrown authentication exception or session-RPC exception becomes 503 `unavailable`; gateway failures have their own recorded status. Do not assert a uniform outage code. Restore only the staging fault and verify unchanged observations plus recovery to A-02's disabled result. Do not modify a shared/live network dependency. |

Sources: [notification HTTP handler](production-notification-http.ts), [worker entrypoint](release-host/worker.ts), [worker controls](release-host/notification-worker-controls.sql), [public bridges](release-host/production-worker-rpc.sql), and [production ingress/worker tests](production-notification-worker.test.mjs). These negative results do not verify Apple's signature service, delivery, or production configuration.

### A3. Household, eligibility requests, free data, and privacy

| ID | Procedure | Expected result and evidence |
| --- | --- | --- |
| A-12 | With feature enforcement OFF, use real household APIs and ordinary sessions to read/create permitted synthetic household data; attempt the same against `HOUSEHOLD_B` | Existing household policy still decides access. The additional billing INSERT policy preserves permitted creation while OFF but cannot authorize an unrelated household, including for an App Owner. Fingerprint unrelated/shared records before and after. |
| A-13 | Member calls `request_family_adult_review` with own versus another membership; reads `get_my_family_adult_review`; withdraws own pending request | Own request becomes pending; another membership returns false; own status only; withdrawal succeeds without creating eligibility. Repeat request behavior respects the implementation's 24-hour resubmission rule. No age claim is inferred. |
| A-14 | Non-owner and AAL1 reviewer call review/list RPCs; an AAL2 applicant attempts self-approval; independent AAL2 reviewer supplies `p_independent_check:false` for approval | Reject unauthorized/MFA calls; self-approval and missing independent-check approval return false. No attestation row. The current real owner helper distinguishes `app_owner_required` and `mfa_required`; do not hardcode the fixture's combined error string as a hosted requirement. |
| A-15 | Ordinary/anonymous/service callers try direct mutation of eligibility, review, usage, and clearance tables | No grants permitting direct mutation. Only intended reviewed RPCs may act with real verified sessions. The service role has bridge execution, not blanket candidate-table access. |
| A-16 | While billing lookup is disabled/unavailable, check bundled Bible, personal prayer, manual/saved notes, permitted existing household records, export access, and deletion entry | No new blanket billing gate. Existing resource/Auth policies continue to apply. Test both UI and direct permitted resource calls; do not infer that the fixture-only feature matrix is deployed to every product route. |
| A-17 | Export a manifest of known synthetic records using the actual privacy UI, then compare each expected table/field and actor boundary | Verify completeness and isolation, not just a successful download. `exportUserData` currently enumerates tables and substitutes `[]` on query failure; missing expected data is an issue. New billing/usage/export coverage and retention treatment remain decisions, not implied coverage. |

Review RPC bodies use the actual parameter names: `request_family_adult_review({p_membership})`, `review_family_adult_eligibility({p_membership,p_decision,p_independent_check})`, and `withdraw_family_adult_review({p_membership})`. Calls use the user's real session; a client must never choose its account identity. Source: [adult review SQL](release-host/feature-adult-review.sql), [owner MFA helper](../../supabase/migrations/20261204051947_harden_owner_overrides_and_record_associations.sql), [privacy client](../../src/lib/productionEngine.ts).

### A4. Deletion and recovery — synthetic records only

Deletion is not one atomic operation across Auth and application tables: the [delete-account function](../../supabase/functions/delete-account/index.ts) verifies the caller, executes `delete_account_data`, and then separately deletes the Auth user. A profile-cascade test alone does not cover this flow. Record the effective deployed function definition and compare it to the tracked [shared-family deletion migration](../../supabase/migrations/20261115193033_build148_shared_family_accounts.sql).

| ID | Procedure | Expected result and evidence |
| --- | --- | --- |
| A-18 | Delete `DELETE_A` through the normal authenticated `delete-account` path, with synthetic profile/data/session/usage/seat fixtures and before fingerprints | 200 `{ok:true}` only after data and Auth steps complete. Auth/session access ends; intended profile, usage, review and seat cascades occur. Unrelated accounts stay unchanged. Purchase-lineage ownership is not transferred; preserved pseudonymous ledger fields are reported for the pending retention decision. |
| A-19 | Fail the data RPC within its transaction using a reviewed staging-only failure mechanism; retry after removing the fault | 500 `deletion_failed`, `step:"data"`; transactional application rows remain. Retry completes without unauthorized side effects. Capture rollback evidence, not merely the UI error. |
| A-20 | Let application deletion commit but induce failure in the separate Auth-delete step; remove the fault and retry, including relaunch/re-entry | 500 with `step:"auth"`, no false success. The account may still exist after its profile is removed; prove the user/operator can finish deletion without creating a replacement profile or fake onboarding. Successful retry removes Auth/session access. If retry is unreachable after relaunch, record a blocker. No current packaged fault-injection facility is claimed. |
| A-21 | Delete a synthetic Family adult, then a separate synthetic Family owner with a remaining adult, then a separate sole-owner household | Verify actual shared-family behavior: removing an adult preserves the other member's data; an owner with a successor transfers household ownership through the existing deletion logic; no-successor case follows the existing household deletion rules. Candidate seats/reviews cascade appropriately; no old subscription allocation is reassigned to the successor. |
| A-22 | Seed only explicitly labeled synthetic ledger rows with release controls OFF; take an encrypted backup and restore into a distinct empty disposable local target using the reviewed prerequisite allowlist and exact candidate package, or another separately approved destination | Compare canonical sorted hashes/counts for lineages, transaction owners, observations, and any additional tables included in the backup scope. Gates, private grants, revoked outcomes, and schema identity match; no claim/purchase evidence is generated. Verify application/Auth dependencies separately. A local restore proves the recorded local restore scope, not the hosted provider's recovery service. No second paid project is authorized by the one-project proposal. |
| A-23 | Execute reviewed emergency-disable on the staging copy twice, with server controls already OFF and no schedule | Database billing/feature/grace switches remain false; ledger observations and membership data unchanged; repeat invocation harmless. The separate Library configuration is not modified. Do not drop schema or imply a refund/cancellation. This OFF-to-OFF check does not prove an enabled live service can be stopped; that later drill belongs to Stage B. |
| A-24 | Read aggregate operations health before/after recovery and reconcile expected fixture counts | Use [operations-health.sql](release-host/operations-health.sql). A clean empty run expects billing disabled and zero queue/review counts; seeded or aged scenarios require their documented counts. A nonzero stale-lineage count after time passes is not automatically corruption. No account/transaction/token identifiers in monitoring output. |

The existing local recovery exercise restores only `lineages`, `transaction_owners`, and `observations`; its historical result does not approve rerunning the unsafe full-replay workflow. It is not a complete project backup/restore claim. Hosted restoration needs its own tool-specific procedure, compatible schema, Auth dependencies, expiry handling, storage scope, access checks, and measured recovery time, using an already approved destination or separately approved cost. Do not run the local workflow's `supabase db reset --local` against a hosted target. No retention/purge job is authorized; consult [BILLING-PRIVACY-RETENTION-DRAFT.md](BILLING-PRIVACY-RETENTION-DRAFT.md).

### A5. Optional separate Library baseline

If separately included, install the default-OFF [Library rights candidate](release-host/direct-library-rights.sql) and prove pre-existing permitted source/chunk reads still work, no extra grants appear, and the clearance register is empty/private. Record the pre-existing RLS policy contribution. The existing [direct-library-rights-checks.sql](direct-library-rights-checks.sql) deliberately enables the fixture switch inside a rolled-back local transaction; it is **not** an all-controls-OFF hosted script to paste into Stage A.

The active bundled WEB/RV1909 reader is independent of this Library policy. Keep source-edition provenance separate from licensing other resources, server AI retrieval, REACH's direct Library reads, sermon material, or model output. [Scripture provenance](SCRIPTURE-PROVENANCE.md) does not grant rights for those routes.

## 5. Stage B/C scenario matrix — blocked until the relevant design exists

These rows specify required outcomes so the later design is reviewable. They are not permission to activate controls or an assertion that all named benefits have a protected runtime endpoint. Positive database policy tests may use explicitly labeled synthetic state only within an approved isolated test design; genuine Apple rows must originate from Apple's verifier/API. Never relabel Sandbox events as Production.

| ID | Scenario and operation | Required outcome; prerequisite/evidence |
| --- | --- | --- |
| B-01 | Free, Plus, Family purchaser, accepted Family adult, personal complimentary, translation-only, App Owner: Ask and Today reflection paths | Reconcile implemented endpoints against owner-approved benefits. Current provisional per-account UTC-day attempts are 5 / 50 / 50 / 50 / 200 as applicable; translation-only does not add subscription quota. Deep-study Free requests deny. These values are test baselines pending caps/cost approval, not advertised allowances. |
| B-02 | Concurrent reserve at the last remaining quota slot, independent accounts, UTC midnight, caller-supplied date/plan/limit/owner flags | Atomic success count never exceeds remaining allowance; account/day separation; exactly the correct new UTC bucket; untrusted fields cannot change trusted arguments. Use a bounded harness without model spend for concurrency. Hosted `clock_timestamp()` is not an injectable test clock: use a controlled actual UTC boundary or label an approved synthetic-time test separately. |
| B-03 | Quota/membership outage; safety-support request; repeated/failed generation attempt | Unknown paid state returns unavailable without granting; safety support bypasses only billing while existing consent, safety, and rate controls remain. Reservation counts attempts, not tokens or successful answers; capture billing and provider outcomes separately. Never disable crisis handling to test a paywall. |
| B-04 | Family invite/list/accept/revoke with real authenticated sessions and independently eligible memberships | Only paid Family purchaser with household `OWNER` membership can invite the eligible `ADULT` in that same household. One additional active seat; pending does not grant; only recipient accepts. Ordinary clients cannot choose actor identity or call service bridges directly. Capture both semantic result and HTTP status: `status:"ok"` with `false`/null is not successful allocation. |
| B-05 | Duplicate/concurrent invitations, expired pending invitation, recipient withdrawal, payer revocation, leave and rejoin with a new membership ID | No duplicate active allocation; expired invitation cannot be accepted; revocation stops sharing without deleting membership/existing content; old membership/seat consent never revives after rejoin. A fresh eligible membership and new invitation/acceptance are required. |
| B-06 | Eligibility expiry; independent reviewer approval/revocation; account ban/delete; payer expiry/refund/revocation; unrelated household access | Shared eligibility ends when any required condition fails. No self-approval, AAL1 approval, or client-declared adult qualification. Reverification after withdrawal does not revive old consent. Paid/owner scope never overrides resource authorization. Real independent eligibility procedure/reviewer coverage remains required before advertising two-adult allocation. |
| B-07 | New child/walk INSERT with enforcement versus existing SELECT/UPDATE/DELETE; Plus/complimentary/owner/shared rights | New family-content policy intersects existing household policy. Plus/personal complimentary alone do not grant Family. Existing records, progress, free prayer, privacy export/deletion remain available under their own permissions after downgrade. The generic feature-policy fixture is not proof that every plan promise has a deployed endpoint. |
| B-08 | Separate commercial Library switch and synthetic clearances; changed/expired/missing rows; parent/chunk mismatch | Empty register denies; valid exact-row digest permits only pre-existing authorized source and chunk; changed or expired row denies; a cleared chunk cannot bypass an uncleared parent. Real clearance remains empty until exact content/edition/territory/distribution/AI rights are reviewed. Stage B fixture entries approve no real resource. |
| B-09 | Ask commercial retrieval with empty/invalid clearance and prior cached retrieval | Server's separate AI-rights gate filters uncleared sources and avoids its legacy retrieval cache. Library RLS does not protect service-role AI reads. Inspect the actual retrieval route; do not infer model-output or sermon rights from this test. |
| B-10 | Notification/refresh queue competition, lease expiry, stale worker commit, duplicate replay, conflicting hash, unknown lineage, unavailable Apple/storage | One live claim; stale lease cannot commit; idempotent identical replay; conflict/unknown outcomes never acknowledged as success; notifications do not establish account ownership. Unbound/review/exhausted jobs are quarantined and current verified observations preserved on uncertainty. |
| B-11 | Worker bounds/backoff and emergency disable from a permitted isolated enabled state | Current coordinator handles at most five notification jobs and five refresh jobs per call; public enqueue requests 50; leases last five minutes and exhaustion is bounded at eight attempts. Stop on retryable outage; record actual durations/attempt counts. Restore only verified legitimate access after a tested recovery; leave controls OFF at completion. |
| C-01 | Genuine Sandbox same-account purchase/restore, older valid proof/current status, cross-account claim, wrong product/environment | Actual signatures and current status verify; actor/appAccountToken/lineage match; no cross-account ownership transfer. Acknowledged transaction ID matches the presented proof only after durable storage. No client-provided plan/status or synthetic proof may yield a purchase PASS. Requires environment-safe claim/storage design. |
| C-02 | Genuine monthly/annual trial, renewal, expiry, billing retry/grace, refund/revocation, pending/cancel, restart and finish ordering | Provider evidence and exact native candidate identity establish each lifecycle independently. Grace requires matching verified renewal evidence plus approved grace policy, never status 4 alone. Trial dates/eligibility and localized prices come from the provider. Do not infer Apple recovery from synthetic tests or correspondence. |

Implementation references: [usage/Family bridges](release-host/usage-family-api.sql), [Ask gate](../../supabase/functions/the-way-intelligence/subscriptionGate.ts), [Ask server route](../../supabase/functions/the-way-intelligence/index.ts), [feature adapter](release-feature-access.ts), [feature tests](release-feature-access.test.mjs), [actual membership integration tests](release-host-integration.test.mjs), [refresh queue](entitlement-refresh-queue.sql), [worker coordinator](production-reconciliation-coordinator.ts), [commercial source gate](../../supabase/functions/the-way-intelligence/commercialSourceGate.ts). The [Family fixture tests](family-seats.test.mjs) are useful policy references but do not replace actual household API tests.

### Product scope to carry forward

The [owner-approved launch specification](../../docs/subscription-launch.md) already establishes the base US catalog: Personal Plus $5.99/month or $49.99/year; Family $9.99/month or $89.99/year; Church $29/month or $290/year; up to ten assigned Founding Churches $14.50/month or $145/year. The document records seven-day personal/Family and fourteen-day Church trial implementation defaults. Do not ask to reapprove the entire catalog as a prerequisite to this staging packet.

The unresolved work is specific: AI/sermon allowances and measured cost, implementation coverage of promised paid operations, downgrade behavior, independent Family eligibility, purpose-specific retention, resource rights, and Church provider configuration. The current Apple candidate product map covers personal Plus/Family monthly/annual products; it does not certify Church checkout, founding discount persistence, or separate translation billing. Complimentary grants do not start/cancel/refund subscriptions. Do not advertise unlimited usage or invent a paid REACH/local-recommendation operation from the generic policy names.

## 6. Runtime limitation and minimal separate staging design

### What is already parameterized

| Component | Environment capability |
| --- | --- |
| [Apple SDK adapter](apple-server-adapter.ts) | Explicit protected `Production` or `Sandbox`; matching verifier/API environment, fixed bundle and pinned root, no automatic environment fallback. |
| [Notification classifier](notification-policy.ts) and base [inbox](notification-inbox.sql) | Explicit environment and environment-keyed inbox records. Classification is not an entitlement grant. |
| Existing [hosted Sandbox receiver](hosted-sandbox/index.ts) | Genuine Sandbox **TEST-only** receipt metadata; no purchase or entitlement path. Preserve it as a separate diagnostic service. |
| Current user/notification/worker hosts | Fixed Production adapters plus the shared production release gate. |
| Purchase binding, entitlement/grace policy, reconciliation, refresh, and production SQL bridges | Production-only assumptions remain throughout the stack; ledger observations explicitly constrain `environment='Production'`. |

The [deployment gate](release-host/deployment-gate.ts) requires both production environment flags literally true, a canonical `https://<20-character-reference>.supabase.co` origin matching `SOLAPATH_BILLING_EXPECTED_PROJECT_URL`, and the database switch true. It rejects arbitrary/custom/local origins. The current host therefore cannot exercise a positive staging claim with all production controls OFF. Changing only the SDK environment would still fail [purchase binding](purchase-ownership-binding.ts), [entitlement policy](entitlement-policy.ts), [grace policy](billing-grace-policy.ts), [reconciliation](reconciliation-worker.ts), [refresh](entitlement-refresh-worker.ts), and [ledger constraints](entitlement-storage.sql). Altering a verified Sandbox payload to say Production would invalidate the intended trust model.

### Recommended smallest next design, if diagnostic coverage is needed

Prepare a **separate staging diagnostic entrypoint**, leaving all production entrypoints and their gates unchanged. This is a design recommendation, not an implemented adapter or deployment instruction. Its minimum review criteria are:

1. Explicit protected staging mode and independently recorded exact project-origin/reference binding. Hard-deny the known associated project `tmdozaxdvammarxsxjai`, any other known live project, missing/mismatched identity, and noncanonical origins. An environment label alone is insufficient isolation.
2. Require production approval/billing controls to remain OFF. Stage-specific configuration must not be translated into production approval. Fail startup on contradictory mode or production destination. Keep the staging entrypoint out of the production assembler/deployment allowlist.
3. Reuse real bearer verification and active-session checking. Separate ordinary-user diagnostics, signed Sandbox notification verification, and operator management; do not add client-controlled actor IDs, plan flags, timestamps, fixture toggles, or arbitrary RPC forwarding.
4. Limit the first adapter to session/status diagnostics and, once genuine proof exists, **read-only Sandbox signature/current-status diagnostics** using the existing Apple adapter/classifier. No purchase acknowledgement, entitlement writer, Family allocation, worker scheduler, or Production Apple call. Restrict callers and egress; sanitized output must not expose receipt/account/transaction identifiers.
5. Give that artifact its own digest and test record. Any shared handler tested through a different adapter remains an adapter-specific result; it does not prove unchanged production entrypoints passed a positive claim.

This narrow adapter is smaller and safer to review than pretending the entire purchase stack is already Sandbox-ready. It also does not unlock Stage B/C by itself. Successful Sandbox claims require a reviewed environment contract across verification, policy, types, responses, ownership keys, ledger/queue/grace storage, and worker RPCs, with genuine Sandbox rows isolated from Production state. Successful synthetic policy lifecycles require an explicit isolated fixture/state design without changing production approval semantics. Those changes and any separately controlled checkout build need their own implementation review and test evidence.

**Decision recommendation:** proceed with the target/cost review and Stage A packet first. Keep positive claim, enabled Family/quota, and genuine Apple lifecycle rows blocked. Do not spend on or deploy an adapter solely to conceal this limitation; approve a specific additional diagnostic or lifecycle scope once its purpose and isolation are concrete.

## 7. Evidence, stop conditions, cleanup, and exit

For each row record: run/scenario ID, exact artifact/source digest, isolated target identity, actor alias and session class, UTC request start/end, gateway/function request ID, sanitized request shape, HTTP status/body or SQLSTATE, before/after counts and canonical hashes, expected/actual comparison, and disposition. Link restricted raw evidence separately. Record `NOT RUN`, `BLOCKED (reason)`, `PASS (evidence)`, or `FAIL (evidence)`; a returned 200, green local fixture test, or empty log is not sufficient by itself.

Stop the affected run immediately for a destination mismatch, real customer data, unexpected external send/provider spend, enabled production/checkout control, identity leakage, unexplained ledger/permission change, non-idempotent destructive retry, or incomplete restoration. Preserve evidence and investigate; do not widen grants, bypass release checks, retry a mutation indefinitely, or alter the expected result to achieve a pass.

At completion, the operator must:

1. Confirm all release/enforcement/grace/Library switches OFF and no schedules, external-send jobs, or pending test fault remain. Capture the aggregate health snapshot and the exact configuration diff.
2. Revoke synthetic sessions and remove run-specific test credentials. Restore original staging Auth/gateway settings where a reviewed fault test temporarily changed them. Never rotate or delete a live project's credentials as cleanup for this run.
3. Reconcile every seeded object against the fixture manifest. Delete only the approved synthetic fixtures or tear down the approved disposable destination after evidence is secured. Do not use an unqualified schema drop or whole-project reset on a shared destination.
4. Verify unrelated fixture records and preserved shared-data fingerprints, inspect partial-deletion results, and dispose of synthetic backups/dumps on the recorded schedule. Retention of real billing data remains a separate unresolved decision.
5. Publish a sanitized Stage A result with remaining blocked rows and defects. A full hosted/lifecycle qualification cannot be declared from Stage A. Public submission, payment activation, additional feature promises, and release approval remain governed by [RELEASE-GATES.md](RELEASE-GATES.md).

**Current exit record:** artifacts and exact-source CI evidence prepared; fresh project proposed but not created; safe prerequisite bootstrap still blocked; no hosted rows executed, no credentials recorded, no release control changed, and no lifecycle PASS asserted.
