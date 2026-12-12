# A-17 staging fixture installation — December 11, 2026

**Fixture installation VERIFIED. Genuine client qualification NOT RUN.**

Only SOLAPATH Staging V2 (`axlfbhiedcrefyffmfvs`, PostgreSQL 17.12) was changed.
The user created three confirmed disposable email users through Supabase's
supported account controls. Independent inventory verified the expected account
bindings, three email identities, no prior sign-in, and no sessions, refresh-token
rows or MFA factors. No passwords, credential hashes or tokens were read.

The [machine-readable record](A17-FIXTURE-INSTALLATION-2026-12-11.json) contains
source identity, SQL/expectation hashes, aggregate inventories, configuration
observations and workflow-trigger audit. Actor IDs and raw fixture exports are
excluded. The non-secret fixture nonce permits reconstruction from the three
named staging accounts while keeping their IDs out of public evidence.

## Operation and verification

- Implementation source: `751bc2af256af25f19b08e12f4ff637c218d258c` on
  `codex/staging-v2-security`.
- Exact composed seed SHA-256:
  `433ef2e2aee8f3726914ddb88ee4032cd791ef83de4a40a6d38aa4348023ded7`.
- Exact composed read-only verifier SHA-256:
  `cb8ce032b471ddf0a1c0face1a465cf1694cf9c7f1b6f89519d0ffc589bf8d97`.
- Atomic application: `2026-12-12T05:49:22.117Z` through
  `2026-12-12T05:49:23.710Z` (11:49 p.m. Central, December 11).
- Independent read-only verification completed at
  `2026-12-12T05:49:32.320Z`, with `a17_fixture_values_verified`.
- Separate post-inventory observation:
  `2026-12-12T05:50:03.979601Z`.

All **1,072 seeded application rows across 24 tables** match their independently
declared values. The verifier also checks the pinned 43-relation catalog, RLS and
grants, authority functions and helper permissions, absence of custom application
triggers/cron wiring, and unrelated data remaining empty. The transaction made
application INSERTs only: no Auth writes, DDL, policy changes or grant changes.

| Verified inventory | Count / state |
| --- | --- |
| Confirmed, never-signed-in fixture users / email identities | 3 / 3 |
| Profiles / households | 3 / 2 |
| Household OWNER / ADULT memberships | 2 / 1 |
| Auth sessions / refresh-token rows / MFA factors | 0 / 0 / 0 |
| App Owner assignments / adult eligibility | 0 / 0 |
| Billing release / purchase binding / grace / feature enforcement | All disabled |
| Exposed schemas / maximum API rows | `graphql_public`, `public` / 1,000 |
| Auth hooks / enabled security email notifications | 0 / 0 |

A's household includes C as an ADULT; B owns an unrelated household. These
memberships do not create App Owner privileges or subscription eligibility.
Expected exports remain A: 1,024 rows, B: 20, C: 16. C's omission of shared
household categories by the current collector remains a documented scope gap.

## Validation and limits

- Exact generated packet: **4/4 local checks passed** in PGlite under Node
  24.24.0. This rehearsed the exact SQL and all expected records. Local synthetic
  Auth setup stayed inside the in-memory engine.
- Existing focused hosted-package regression suite: **49/49 passed** under
  cached Node 22; zero failed, cancelled, skipped or TODO cases. Provider HTTP
  behavior in this suite is simulated.
- Previous full source validation remains **884 Node tests and 11 Python tests
  passed**. It was not rerun for this documentation-only change.
- Current genuine ordinary-client checks: **0 of 122 executed**. Management SQL
  verification is not proof of Supabase-issued bearer acceptance or client RLS.

All 19 isolated-branch, 19 integration-branch and 11 main-branch workflow
definitions were audited. Their push filters exclude this isolated branch, there
is no open PR for it, and Codemagic has no automatic triggering section. No
workflow was dispatched, no signed build was created, and no production or
billing operation occurred. No user or secret was deleted.

## Continue from this fixture

Do not recreate accounts or replay the seed. Keep the existing manifest paired
with a clean checkout at its implementation source. Reconstruct a lost packet
with the recorded nonce and IDs retrieved only from the three named V2 accounts;
the standalone/composed SQL and expected-data hashes must match this record.
Reconstruction is offline and does not authorize applying the seed again.

Before the 122 genuine-client checks, perform a fresh read-only verification and
configuration preflight and supply credentials only through supported secure
runner input. The installed fixture does not supply or expose the user-entered
passwords. No secure credential input to this local runner has occurred yet. Do
not put passwords in chat, source, reports or ordinary tool arguments. The runner
is local-only and refuses GitHub Actions; no workflow has been prepared for it.

A-17 remains BLOCKED pending genuine client evidence, signed V2 device checks,
complete-account/shared-adult scope and retention/cache lifecycle work. A-03
remains BLOCKED under Supabase support case SU-592932. A-14's defined role/MFA
scenario remains scoped PASS. Full current-V2 Stage A, Apple StoreKit and
membership production release remain BLOCKED.
