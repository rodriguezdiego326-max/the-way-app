# A-17 Staging V2 schema candidate — December 11, 2026

Status: **installed and independently inspected in Staging V2**. The
[deployment record](evidence/A17-SCHEMA-DEPLOYMENT-2026-12-11.md) supersedes the
original offline-only status below and records the separate nine-index addition.
This is the schema prerequisite for the bounded 20-category export, not a full
A-17 pass or a general staging application migration. No workflow, account,
secret, signed build, purchase, production change or cleanup is authorized by
this file. The original package/source lock and offline evidence remain intact.

## Scope and source identity

The [read-only preflight](evidence/A17-SCHEMA-PREFLIGHT-2026-12-11.json) at
`2026-12-12T04:16:42.189330Z` found zero users, sessions, profiles and households
in `axlfbhiedcrefyffmfvs`. All four release controls were false, no cron job table
or custom Auth/profile trigger was present, and the 24-relation catalog matched
the previous snapshot. The three required authority-function bodies, owners,
configuration and role execution privileges match the local pinned foundation.
These are observations at that time, not a deployment-time authorization.

[The assembler](../../scripts/assemble-staging-export-schema.mjs) verifies the
[source lock](staging-export/schema-source-lock.json), the existing deletion
package and every selected historical source. It extracts 79 table statements:
19 CREATE TABLE statements and 60 ALTER TABLE statements. `IF NOT EXISTS` is
removed from CREATE statements so collisions fail. Historical policies, backfills,
exception-swallowing blocks, outbound jobs and the deletion RPC are not replayed.
No file is placed in `supabase/migrations`.

| New relations | Access supplied by this candidate |
| --- | --- |
| memories, prayers, walk_reflections, ask_conversations, ask_messages, reach_people, reach_conversations | Authenticated SELECT for the active owner only |
| sermon_notes, legacy_events, legacy_life_seasons, legacy_letters, legacy_milestones, legacy_testimony, legacy_scripture_refs, legacy_year_reviews | Authenticated SELECT for the active profile only |
| family_prayers | Authenticated SELECT for an active member of that household |
| walks, church_profiles, sermons | RLS enabled; no ordinary-client read or write policy/grant |

The existing four export tables and other 20 catalog relations are not altered.
All new tables revoke PUBLIC, anon, authenticated and service_role privileges
before granting SELECT on the 16 export tables to authenticated. INSERT, UPDATE,
DELETE, TRUNCATE, REFERENCES, TRIGGER and MAINTAIN are not granted. This package
deliberately does not enable ordinary creation of records: a separately reviewed
staging fixture procedure is still needed.

## Authorization and integrity

The only new function is `private.staging_export_actor()`. It has no arguments
and delegates to the existing source-verified active-session guard. It uses an
empty search path and schema-qualified names, runs as its trusted owner, revokes
PUBLIC/anon/service execution and grants execution only to authenticated. It
returns the caller's active identity, never another account's data. Existing
private session functions do not gain new client grants. Keep `private` excluded
from Data API exposed schemas; this was verified before installation and must
be rechecked before the later fixture qualification.

New policies check the authenticated actor and the authoritative session/user
rows, including missing, crossed, revoked or ended sessions and banned/deleted
users. They do not grant authority from mutable metadata. JWT signature/expiry
verification remains the responsibility of the genuine Auth/PostgREST boundary;
these SQL tests cannot qualify that provider behavior or close A-03.

Eight profile-owned tables gain profile foreign keys. Walk reflections, Ask
messages and REACH conversations also gain composite parent/owner foreign keys,
so even administrative fixture insertion cannot associate those personal records
with another owner's parent. Optional REACH parents remain nullable. Sermon
references are not redefined as personal-only ownership: notes may refer to
shared church material, while the new Sermons/Church dependency tables remain
inaccessible to ordinary clients in this candidate.

The implementation follows the provider's guidance on
[RLS and private security-definer helpers](https://supabase.com/docs/guides/database/postgres/row-level-security),
[API roles](https://supabase.com/docs/guides/database/postgres/roles), PostgreSQL's
[separate table privileges and row policies](https://www.postgresql.org/docs/17/ddl-rowsecurity.html),
and [restricted function grants within one transaction](https://www.postgresql.org/docs/17/sql-createfunction.html#SQL-CREATEFUNCTION-SECURITY).
These references were checked during this milestone. In particular, RLS alone
does not protect whole-table TRUNCATE/REFERENCES operations, so explicit privilege
revocation remains necessary.

## Offline reproduction

Use cached dependencies and Node 22 from the repository root. The output
directory must already exist, be empty, canonical, and outside this repository.

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs \
  scripts/assemble-staging-export-schema.mjs /absolute/new/empty/a17-schema
node --import ./tests/subscriptions/offline-network-guard.mjs \
  --test scripts/test-staging-export-schema.mjs
```

Packaging writes `a17-staging-schema.sql` and `a17-staging-schema-manifest.json`
with mode 0600, refuses overwrites and performs no database/network operation.
The SQL has a single BEGIN/COMMIT transaction. Its preflight requires the fixed
V2 project/purpose settings, the trusted installer role, the pinned catalog and
authority functions, empty account inventory, controls off, no background job
table/custom Auth triggers and no untrusted CREATE grant on public. Shared locks
on existing tables and a short lock timeout prevent concurrent data writes during
this bounded installation. Postconditions check original catalog preservation,
new table emptiness/RLS/privileges/policies and the helper definition/ACL.

**Project settings are operator assertions, not server identity proof.** A later
operator must bind the connection through a verified management-tool project ID,
verify the package digest and recheck the live state before supplying the two
required settings. Do not make the script set its own target assertion and then
claim that this verified the server. Do not apply the exported internal `body`
outside a transaction. No apply command or workflow launcher is included here.

## Evidence and limits

The [validation record](evidence/A17-SCHEMA-VALIDATION-2026-12-11.json) contains
exact counts, commands, source/package/log digests and limitations. The new suite
uses real PostgreSQL through PGlite and the source-locked 24-relation foundation.
Only local Auth shims supply synthetic identities/session claims; no real bearer
is minted or accepted as evidence.

The suite checks transactional refusal/rollback; every new table's ordinary
read/write boundaries; missing, malformed, crossed, ended, revoked, banned and
deleted-session cases; metadata impersonation; cross-owner foreign keys; all 233
allowed export columns; and the actual application collector through a SQL query
adapter capped at 37 rows. A exports 1,024 records, including 1,005 memories in
28 pages; B exports 20; C exports 16 personal records and no owned household.
Per-record IDs/counts and explicit seed values are compared independently. This
does not claim every database-default value was independently modeled.

C is an ADULT member of A's household and can read its family prayer directly.
The current collector intentionally filters to owned households, so C's export
omits that shared household. This scope gap remains open. Private nested canaries
are removed, and failed reads/session checks return only the fixed export error
without a partial file. These are synthetic local checks, not hosted PostgREST
pagination, genuine user authorization, or iPhone delivery evidence.

## Next bounded milestone

The controlled V2 installation and independent metadata verification are now
complete. Prepare the hosted A/B/C fixture and independent expectation procedure
next, preserving provider-issued users/sessions and the fixed staging target.
The local Auth-shim fixture must never be used as a hosted seed. Application
export qualification follows only after its own prerequisites are verified.
The [iPhone runbook](STAGING-EXPORT-RUNBOOK.md),
full privacy inventory/retention decisions and genuine provider/device checks
remain required. A-03 remains BLOCKED, A-14 retains its scoped verified PASS,
and full Stage A, Apple StoreKit and production membership release remain blocked.
