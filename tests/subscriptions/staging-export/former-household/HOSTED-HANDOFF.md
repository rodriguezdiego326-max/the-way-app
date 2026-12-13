# V7 former-household hosted validation

The packet is **installed and independently verified** only on **SOLAPATH Staging V2** (`axlfbhiedcrefyffmfvs`). [Run 115 subsequently passed all 29 genuine-client checks and independent post-run verification](HOSTED-QUALIFICATION.md). This handoff preserves the installation and runner design; the linked qualification contains the completed result.

Installed source: `5fe3ddf458c36acec4777f1331cd9c6069b7ba30`. Migration: `a17_former_household_export_v7_and_expired_fixture`. The 736,663-byte packet has SHA-256 `945777f0fc2227963c30c263a648da72656096922337b28d3475285dd1e65212`. Independent read-only verification passed at **4:09:54 a.m. Central on December 13** with three users, zero sessions/refresh rows/MFA, zero active administrators/adult eligibility and the same two inactive role rows. Security advisor findings are unchanged. The [client plan](../../evidence/A17-FORMER-HOUSEHOLD-CLIENT-PLAN-2026-12-13.json) pins the installed source, all fixture expectations and the reviewed runner inputs.

## Fixture and preservation

The existing 72 reviewed relations contain 5,235 rows. The packet preserves every original row and adds exactly **1,017 expired, revoked synthetic invitations** to `public.family_invitations`. The added invitations do not enter any current-household v6 category, so all Build 310 expected exports stay unchanged.

The fixture covers issuer, acceptor and both roles, erased counterpart links, a fully unattributed row, peer-action exclusion, and 1,005 extra issuance rows. Independently prepared v7 expectations are:

| Account | Former-household rows | Complete export rows |
| --- | ---: | ---: |
| A | 1,011 | 6,100 |
| B | 3 | 71 |
| C | 5 | 74 |

Each complete file has **69 categories / 520 allowed fields**. These are synthetic fixture expectations, not totals for real users.

The installer first runs the exact retained v6 verifier and the guarded v7 schema packet. It then adds the independently generated invitations and checks both all retained rows and every new row. Existing v6 function definitions, schema, authority, disabled controls and fixture values remain pinned. The new verification excludes only the deterministic new IDs when comparing the original invitation set, then separately compares every added row with its expected value. An optional guarded cleanup removes only those exact new rows after verification; it does not remove the export functions.

No users, sessions, passwords, administrator grants, live invitations, purchases, notifications or retention settings are created by the installation packet. Its source-controlled generator performs no networking.

## Genuine-client runner

The registered `Validate SOLAPATH` workflow can run the exact v7 branch using its existing manual inputs. The new jobs require the repository, branch, full reviewed source SHA, attempt 1, a clean GitHub-hosted checkout, a matching installation record, and a fresh independently observed preflight. They use only the existing three test-password secrets and fixture binding. The full offline suite runs before credentials are supplied to the live runner.

The **29 checks** require genuine provider-issued/accepted bearers; exact A/B/C v7 files; unchanged v6 fields; over-1,000-row completeness; inactive roles conferring no authority; private-schema denial; rejection of other-account arguments; local sign-out; and denial of the same revoked bearer. The transport permits only reviewed Auth reads/sign-in/local sign-out and export routes on the fixed staging origin. It performs no refresh, admin API, schema mutation, purchase or messaging request.

The runner's only artifact is a validated, sanitized receipt. It omits passwords, bearers, refresh tokens, actor identifiers, full exports and provider diagnostic messages. An independent post-run database verification and zero-session inventory remain required before hosted qualification can pass. Genuine hosted validation does not establish native or phone behavior.

## Offline validation and advisor baseline

**954/954 release tests pass** across 54 test files, including 61 new runner/packet tests. Changed-file lint and typecheck pass. Tests execute the actual new SQL and TypeScript together; simulated provider routing is explicitly not live PostgREST evidence. Fixture cleanup restores the original 5,235 rows, and deliberate source, credential, response, grant and row changes block success.

The fresh pre-install verification passed at **4:07:58 a.m. Central on December 13, 2026**. The dashboard showed only `public` and `graphql_public` exposed, a 1,000-row limit, no Auth hooks and all seven security-email switches off.

The existing security advisor baseline has 22 informational [RLS-without-policy findings](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) on intentionally default-denied relations and 11 [authenticated definer-function warnings](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) on existing functions. This change must add no advisor finding. The new public function is invoker; its private definer has an empty search path, fixed actor/session checks and scoped execution grants.

Full A-17, retention approval, device qualification and release readiness remain false.
