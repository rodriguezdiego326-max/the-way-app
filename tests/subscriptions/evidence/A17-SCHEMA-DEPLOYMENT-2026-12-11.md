# A-17 Staging V2 schema installation — December 11, 2026

**Completed:** the reviewed export schema is installed in SOLAPATH Staging V2
`axlfbhiedcrefyffmfvs`. All 20 export dependencies now exist. This closes the
schema prerequisite, not genuine export qualification or full A-17.

The [machine-readable record](A17-SCHEMA-DEPLOYMENT-2026-12-11.json) contains
preflight/post-install metadata, SQL identities, validation commands and remaining
gates. The [independent catalog](A17-INSTALLED-CATALOG-2026-12-11.json) preserves
43 application relations and detailed constraints/indexes for the 19 new tables.
No credentials or account records are included.

## Applied and independently verified

| Migration | Version | Query bytes | Query SHA-256 |
| --- | --- | --- | --- |
| `staging_a17_export_schema` | `20261212044350` | 83,626 | `468853fa79518cdb65dd39be3efb1a46de6ea78d9084c975f45c6d31b539baaf` |
| `staging_a17_export_supporting_indexes` | `20261212044655` | 3,525 | `9385cb9ef9d16cff1f7bdd33a21b772d2cc18808f9edd727228dca2a1eb7abae` |

The first migration uses the unchanged schema body reviewed at
`c81309cc837702c221d0ff3dc4dfb475f48382c3`. Its standalone package SHA-256 is
`3ca7f5247ad2bb315e21b1a310bd737616ba1abe6b59b2220a6258f1af9f169c`.
The management payload omits the standalone outer BEGIN/COMMIT because the
provider owns the migration transaction and history write. This follows
[Supabase's embedded-transaction guidance](https://supabase.com/kb/troubleshooting/partial-migrations-and-schema-inconsistencies-from-embedded-transactions-13ae82).
Local tests verify rollback after SQL failure and after a migration-ledger conflict.
Both recorded migration bodies independently match the submitted byte counts and
digests. No historical migrations were replayed or added to `supabase/migrations`.

Before installation, the management project identity, fresh 24-relation catalog,
authority functions, empty accounts and disabled controls were checked. The
[Data API settings](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/integrations/data_api/settings)
exposed only `public` and `graphql_public`; `private` and `billing_candidate`
were excluded. Settings were read without modification.

At `2026-12-12T04:47:13.696283Z` (10:47 p.m. Central, December 11), the 19 new
tables were empty and had RLS enabled. Sixteen permit authenticated SELECT under
the reviewed policies; three dependency tables remain unreadable to ordinary
clients. All three API roles lack writes to the new tables. The new helper has
an empty search path and no anonymous/service-role execution. Existing authority
functions are unchanged. Users, sessions, profiles, households and app admins
remain zero; billing, binding, grace and feature controls remain false.

The first advisor pass exposed 12 new unindexed foreign-key constraints. Nine
supporting indexes resolve all 12, including overlapping composite references.
The final advisor scan completed security/performance/health coverage. It retains
five RLS performance warnings, nine privileged-function warnings, 15 pre-existing
unindexed foreign keys, one Auth connection-setting notice, 20 policy-free RLS
tables and 26 unused indexes. The three new policy-free tables are deliberately
restricted dependencies; 25 new indexes are unused because the project is empty.
These findings remain documented, not dismissed as a zero-finding audit.

## Validation and corrections

- **835/835 Node tests passed**, including 18 installation checks; zero failed,
  skipped or cancelled. **11/11 Python configuration tests passed**.
- Application typecheck and language contract passed. Repository lint: zero
  errors, seven existing warnings. Five changed JavaScript files passed syntax
  checks and explicit lint with zero errors/warnings.
- Local PostgreSQL is **19.0** via PGlite; hosted PostgreSQL is **17.12** (Supabase
  image `17.12.0.002`). This is not an engine-matched hosted regression run.
  Comparison covers all 43 relations, 63 constraints and 49 indexes. All column
  nullability matches. PostgreSQL 18+ additionally stores named NOT NULL entries
  in `pg_constraint`; exactly 86 such local entries are cross-checked against
  column nullability before normalization. See the
  [PostgreSQL release notes](https://www.postgresql.org/docs/18/release-18.html).
- An initial comparison also revealed nondeterministic ties in the pinned
  inventory's foreign-key ordering. The comparator now sorts complete reference
  tuples, preserving every entry. Tampered policy/column/count/constraint/index
  metadata remains rejected. No live permission was loosened to make tests pass.
- Tests used the repository's Node network guard and cached dependencies.
  This is not an operating-system network sandbox. Deno checks, a signed native
  build, genuine hosted exports and iPhone delivery were not run. Application
  code is unchanged, so the web build was not repeated.

Reproduce installation comparisons locally with cached dependencies and Node 22:

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs \
  --test scripts/test-staging-export-install.mjs
```

The fixture creates only an in-memory database. Never run its synthetic Auth
shims against Supabase or reapply these migrations to the installed project.

## Next milestone and retained release gates

Prepare the hosted A/B/C fixture and qualification runner with independent
expectations, real provider-created users/sessions and fresh preflight. The
[export runbook](../STAGING-EXPORT-RUNBOOK.md) preserves the ordinary-client,
pagination, failure, account-switch and device requirements. No hosted fixture
or user was created in this milestone. A signed V2 candidate and physical iPhone
validation are still required, alongside full-account/shared-adult scope and
retention decisions. Any workflow or signed distribution needs its own applicable
authorization. No accounts or secrets were deleted.

A-03 remains **BLOCKED** pending expiration-specific Edge evidence under
Supabase case SU-592932. A-14 retains its **scoped PASS**, with original evidence
unchanged. Full A-17, current-V2 Stage A, Apple StoreKit and production membership
release remain **BLOCKED**. No production project, billing configuration, release
branch, workflow or store release was changed or launched.
