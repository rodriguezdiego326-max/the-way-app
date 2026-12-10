# SOLAPATH staging bootstrap qualification — December 9, 2026

**COMPLETE for the bounded database milestone:** source-locked prerequisites, contained native Supabase qualification, hosted schema/permission verification, rolled-back household policy fixtures, and 14 anonymous REST denials passed. Hosted migration `20261210052628` stores the exact qualified SQL body. This is not full hosted-app qualification or release approval.

The final checks completed December 9, 2026, at approximately 11:31 PM America/Chicago (December 10 at 05:31 UTC). The original preparation package and empty-project records remain historical evidence.

## Scope and source

This milestone installs and verifies the real minimum database prerequisites for the unchanged 14-module subscription candidate in the separate staging project. Build 281 remains the installed locked internal client; its owner-reported 5A/5B/5C results are separate evidence. App runtime, StoreKit architecture, native purchase flags, and production release settings were not edited. No intentional production deployment was made. An automatically triggered legacy CI replay is disclosed below; absence of outbound activity from that separate run is not established.

The source-locked prerequisite assembler selects 109 complete statements from 12 pinned migration files. It preserves seven application foundation tables, 13 actual helper/RPC functions, all 21 current profile columns, and 16 current foundation policies. Eight of those RPCs implement the real household create/invite/preview/accept/revoke/remove/leave/summary paths. Native Supabase Auth tables, functions, roles, and migrations remain provider-managed; the bootstrap does not create substitutes.

Every selected statement is copied from its pinned source bytes. File and statement hashes, full SQL statement boundaries, source paths, output paths, and overwrite rules are checked. The bootstrap excludes historical allow-all policies, production history replay, backfills, administrator seeds, user triggers, activity/email/push scheduling, network dispatch, and Vault material. Prerequisites and candidate14 must be installed within one caller-managed transaction.

| Artifact | SHA-256 |
| --- | --- |
| `bootstrap/prerequisite.sql`, 44,061 bytes | `7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a` |
| Unchanged `candidate/candidate.sql` | `d550644492cf86bfadc2c8235c1c9eaeb19b0d1143ed433bf6c46ac30e72465c` |
| `staging-hosted-verification.sql` | `cf8d0964671ccf0d2de357a6fe58cbc38a647a4c0ecd636f1f243424e416dc4b` |
| `staging-rls-rollback.sql` | `d56bd869efa8682608a4f7799362bb7ae361d486edf0916f1d20614d765738c1` |
| Anonymous HTTP verification harness | `ef5ed0d3c699892fdcc66126f093d2c702d08e6231172c0613d8ed7c7fa5f1e9` |
| Hosted SQL body, 122,933 bytes | `8c0696c1337d50ef5d8be837dfd6dda56d7d0a7928e19b02d15194a6b7767eda` |
| CLI-generated local transaction file, 123,020 bytes | `357d3e415bb011c0041f635c563a03064bd80129701a8e9ed2d0786eeaf4ad2c` |
| Downloaded successful CI ZIP, 104,757 bytes | `902ef71c6a2e17980a21bcada81812ebc144711bde08163a5f004516acde366e` |

The previous preparation package remains historical evidence. It is not the subsequently tested execution package.

## Containment and native qualification

The reviewed workflow replaces the former full migration replay with an empty startup workspace and the source-locked bootstrap. It creates a Docker internal bridge before native initialization, then checks exclusive network membership, no default IPv4/IPv6 routes, permitted containers, no proxy configuration, and no privileged/Docker-socket escape configuration. Checks run before startup, before SQL, before reset, after reset, and after the database tests. No external connectivity probe is sent.

The local fixture is SQL-only: native PostgreSQL 17 and native Auth migrations/health remain active; Kong and PostgREST are excluded. This does not qualify local HTTP or actual Auth sign-in. The Linux host accesses the internal database only through a fixed loopback relay; its target must be the verified owned DB container on the expected internal network. Reset must discover the new DB container instead of retaining the prior identity/IP. Relay readiness and shutdown are part of the evidence.

Docker's [internal networking documentation](https://docs.docker.com/reference/cli/docker/network/create/#network-internal-mode---internal) permits host access to the internal container IP while preventing external network routing. The [Moby maintainer explanation](https://github.com/moby/moby/discussions/53256) identifies why requested host port mappings are not installed for an internal-only container. The fixed local relay is an implementation choice based on that host-access behavior; it is not a documented Supabase recipe.

| Attempt | Source commit | Observed outcome |
| --- | --- | --- |
| [48473755389](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48473755389) | `92e3e0218b06073fe58c481200b8d5be4f89cd3a` | Preparation stopped because `rg` was absent from the runner. No startup or application SQL. Replaced the fixed-string check with `grep -Fq`. |
| [48473923040](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48473923040) | `ca14e2080f00885f6bb527bcd00e07ab0a31cb81` | Source/package checks and pre-start containment passed. Native startup failed; SQL and recovery did not run. Cleanup passed. |
| [48474902186](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48474902186) | `cdadf3e089c94165c5d8dff9132b99dd954a86f9` | Filtered diagnostics identified connection refusal at local Postgres port 55322. No application SQL; cleanup passed. |
| [48477523396](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523396) | `e1ff87b8bf0c098def50e047714aec10c2a4b87e` | **PASS:** source guards, exact package assembly, native startup, candidate transaction/rollback, replacement-container reset, synthetic ledger restore, household RLS, structural checks, cleanup, evidence finalization, and artifact upload. |

The combined source/containment/diagnostic/relay/transaction-body suite passed **43/43**. Independent relay/helper review passed the included **33/33** checks; this is overlapping evidence, not 76 distinct tests. YAML, all eight Bash bodies, embedded Python, Node syntax, and diff checks passed. The successful runtime used Supabase CLI 2.84.2, Node 22.23.5, Docker Engine 29.4.2, and a PostgreSQL 18.7 client with a PostgreSQL 17 server configuration.

Artifact `16369047922` contains 31 files, including its qualification manifest. Every downloaded file was checked against that manifest, and the ZIP matched GitHub's reported digest. The exact qualified source tree is `d6e522ed6ea7730dc38d95b4c43fc0e705121b55`. The local generated filename is `20261210051111_subscription_staging_qualification.sql`; local direct-psql tests do not claim a migration-ledger entry.

Startup/reset/status logs can contain local credentials and are excluded from artifacts. Failure output is narrowly filtered and redacted. A failed run does not upload a qualified package.

## Hosted target and execution record

The only target for the hosted checks was `solapath-subscription-staging`, reference `ovtkhdsvbkvqjbkujrqw`, in `ca-central-1`. The associated live project `tmdozaxdvammarxsxjai` was excluded from these hosted operations. The [preflight record](STAGING-BOOTSTRAP-PREFLIGHT-2026-12-09.json) records ACTIVE_HEALTHY, no requested application tables, no application migrations, and no Edge Functions before application. Security, performance, and health check coverage was complete. The only initial finding was informational: Auth used a fixed connection count rather than a percentage.

Only a publishable key was retrieved for the anonymous HTTP checks. It was kept outside the repository in protected temporary configuration and deleted with its temporary directory after the checks passed. No service credential or secret key was retrieved. No persistent synthetic Auth account or production dataset was created or copied into staging.

The hosted migration must contain the exact qualified application body without the local wrapper's outer `BEGIN`/`COMMIT`. Supabase's [migration endpoint documentation](https://supabase.com/docs/guides/integrations/supabase-for-platforms#make-database-changes) describes migration history and rollback, and its [embedded transaction guidance](https://supabase.com/kb/troubleshooting/partial-migrations-and-schema-inconsistencies-from-embedded-transactions-13ae82) directs callers to let the migration runner manage atomicity. Preserve both payload hashes, the CLI-generated local filename, and the independently observed server-assigned migration version. Do not manually insert migration history or blindly retry an ambiguous response.

The first hosted apply request was interrupted before its outcome was available. A fresh read found no application tables and no migration record. After the owner explicitly requested retry, the same qualified body was submitted once and returned success. The [execution record](STAGING-BOOTSTRAP-EXECUTION-2026-12-09.json) preserves the application result and actual server-assigned version. Its stored statements array contains one entry of **122,933 bytes**, whose SHA-256 exactly matches the submitted body. The server-assigned version `20261210052628` is recorded separately from the earlier CLI-generated local version.

| Verification | Observed result |
| --- | --- |
| Hosted structural SQL | **PASS:** all expected tables, RLS, role privileges, invoker/service-only billing bridges, authenticated review wrappers, private registry boundaries, restrictive Family INSERT policies, and default-OFF behavior. |
| Hosted household policy fixture | **PASS:** actual household RPCs and resource policies, own-profile isolation, cross-household denials, restricted owner fields, role-escalation denial, App Owner household boundaries, missing-session review denial, and rejection of user-metadata authority. Every fixture was rolled back. |
| Real anonymous HTTPS requests | **14/14 PASS:** six private foundation-table reads and seven protected RPC calls returned HTTP 401 / SQLSTATE 42501; the private candidate schema returned HTTP 406 / PGRST106. Wrong-key, missing-function, empty-success, and redirect responses are not accepted as passes. |
| Final data inventory | Auth users, Auth sessions, profiles, households, household memberships, invitations, child records, family walks, administrator rows, ledger rows, eligibility, seats, daily usage, and review fixtures all **0**. Required static configuration/usage-limit rows remain. |
| Final protection state | **23/23** application tables have RLS. Billing, feature enforcement, and grace database controls are **false**. User-defined application/Auth triggers and the checked application live-endpoint/HTTP/cron wiring matches are **0**. Structural verification also found no active cron job. |
| Deployment boundary | **0 Edge Functions**. No hosted adapter environment, worker schedule, Apple credentials, real Auth sessions, or native client binding was installed by this database milestone. The CI environment's four release controls were explicitly false; this is separate from undeployed hosted adapter configuration. |

Detailed results are in [hosted verification](STAGING-BOOTSTRAP-VERIFICATION-2026-12-09.json) and [anonymous API evidence](STAGING-ANONYMOUS-HTTP-2026-12-09.json). These checks supply bounded evidence toward the larger 37-scenario plan; no full scenario should be relabeled PASS when its actual Auth, API, data-preservation, or lifecycle requirements remain unexecuted.

## Advisor findings and disposition

Post-migration security, performance, and health coverage all completed. There were **no critical findings**, but this was not a zero-finding scan. The complete returned findings and remediation links are preserved in the verification JSON.

| Finding | Count / severity | Disposition |
| --- | --- | --- |
| Authenticated callers can execute SECURITY DEFINER functions | 9 warnings, security | Independent source review found these are the eight existing household RPCs and the private-registry role lookup. They intentionally cross protected table boundaries. All use fixed empty search paths, schema-qualified application references, authenticated grants, PUBLIC/anonymous revokes, and actor identity from `auth.uid()`. No concrete blocker was found for this bounded staging milestone; real-session behavior remains unqualified. |
| Auth RLS initialization plan | 5 warnings, performance | Existing own-profile and household-membership policies evaluate Auth helpers per row. Record a separate performance change and qualification rather than altering the exact tested source during deployment. [Guidance](https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan). |
| RLS enabled without client policies | 17 informational, security | Intentional deny-by-default private registry/candidate tables. Direct client privileges are revoked; controlled functions supply the intended access. Do not add permissive policies to silence the advisor. |
| Foreign keys without covering indexes | 15 informational, performance | Retained for explicit performance review before load qualification. This milestone has no customer workload. [Guidance](https://supabase.com/docs/guides/database/database-linter?lint=0001_unindexed_foreign_keys). |
| Unused indexes | 2 informational, performance | Fresh staging has almost no workload. Do not remove indexes based on these initial counters. |
| Auth connection allocation | 1 informational, performance | The pre-existing fixed connection-count setting remains unchanged. [Guidance](https://supabase.com/docs/guides/deployment/going-into-prod). |

The [per-function privileged RPC review](STAGING-PRIVILEGED-RPC-REVIEW-2026-12-09.md) records the authorization rationale. The nine functions do not themselves revalidate Auth session rows, bans, or token revocation. Invitation preview is scoped by possession of its code and may return its bounded metadata even when that matching code is used, revoked, or expired. Accepting an invitation creates household ADULT membership only; it does not establish verified adult eligibility or a paid seat. These distinctions remain requirements for subsequent real-session qualification.

## Legacy CI replay incident and explicit hold

Publishing the contained-workflow fix also automatically triggered the separate `ios-build220-validation.yml` workflow. Its legacy `isolated-security` job still started Supabase against the full repository migration history. The app-validation job passed, and the legacy job completed its replay and security assertions in [run 48477523412](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523412) before it could be stopped.

An attempt to cancel that workflow was rejected by automatic approval review because canceling the entire run required explicit authorization. A subsequent UI read showed the run had already finished; no cancellation occurred. No pending cancellation approval is needed for the completed run. Its success is **not** containment evidence, and absence of outbound calls from it was not verified. The separate contained run and its independently hashed package supply the bootstrap qualification evidence above.

Commit `366fd26f7832f5ccf0d8a0321553d8ea07f2e013` replaces the legacy SQL job with an unconditional **HELD** error and exit 1 before any checkout, Supabase startup, or SQL. [Run 48478089168](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48478089168) verified that exact hold remotely: the legacy job failed at its HELD step with no database steps, and app-validation passed. [CI evidence](STAGING-BOOTSTRAP-CI-2026-12-09.json) preserves all three run outcomes. Future workflow failures from this deliberate hold are visible unresolved legacy-suite qualification, not a new app regression or a security PASS. Restoring that suite requires its own reviewed minimal prerequisites and isolation; full-history replay must not be restored.

## Next development milestone

Convert the held legacy security suite to a bounded contained test setup, then configure the exact staging adapters and supported synthetic Auth accounts for real bearer/session/MFA/gateway checks. Preserve the existing household and owner-authority behavior while adding that evidence. Full account deletion/export and shared-activity parity require their actual dependency closure; the current prerequisite subset cannot qualify them. The 37-scenario packet, privacy/retention work, product coverage, and independent Apple lifecycle evidence remain open.

## Evidence limits

The bootstrap is the candidate's actual prerequisite subset, not a full application clone. Shared activity, full account deletion and ownership transfer, export, notes/prayer/church/sermon resources, outbound integrations, and direct Library rights remain outside it.

The household policy fixture uses four temporary database-only Auth foreign-key rows and synthetic SQL role claims, then rolls back the transaction. This proves the tested database authorization behavior only. It does not establish real sign-in, valid-user bearer authentication, active-session revocation, MFA, or complete account deletion. Anonymous HTTP tests separately exercise the actual hosted REST boundary; they do not supply real-user session evidence.

Synthetic ledger restore validates only the recorded local table scope, not Supabase hosted backup recovery, genuine Apple receipts, or paid membership entitlement. No genuine Apple purchase, signed notification lifecycle, StoreKit resolution, or release approval is established by this milestone. The separate Library module stays excluded and all hosted billing, enforcement, and grace controls must remain OFF.
