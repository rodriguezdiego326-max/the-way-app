# A-17 personal-record extension and separate export device candidate

Status: **schema and synthetic fixture installed and independently verified in Staging V2; genuine v3 client, native package and device qualification remain pending.**
See the [installation evidence](evidence/A17-PERSONAL-INSTALLATION-2026-12-12.json) and [controlled 288-check CI handoff](STAGING-EXPORT-PERSONAL-CI.md).
The v3 collector adds 28 explicitly projected categories to the 20 existing categories.
It preserves the current OWNER/ADULT household boundary and the final membership/Auth
recheck. The app download screen now invokes v3. The original v1 runner and Run 17
receipt retain their original meaning; they do not qualify this implementation.

## Implemented boundaries

- Every new category has a reviewed field list, ownership column and actual stable
  primary key. `activity_preferences` and `push_preferences` use `profile_id`, not
  a nonexistent `id`. New queries select only reviewed fields and ownership keys;
  owner account IDs and protected service fields are removed from delivered data.
- Nullable fields remain null. Unexpected object/array/scalar types and missing
  selected fields fail the whole export with a fixed diagnostic. Coaching exports
  six approved text fields; notification actor/source information and transcript
  job/failure metadata do not enter the file. A designated person's user-authored
  name/email remains part of that account's own legacy instructions.
- Keyword marks, prayer sessions/updates, prodigal updates, REACH prayer updates,
  and transcript parts must reference a parent collected for the same account.
  The staging schema also enforces the parent boundary through RLS.
- Shared catechism follows Build 148 current household membership. Legacy rows
  outside a current household remain excluded. Other adults' personal notes and
  preferences never become shared merely because a household is shared.
- Pagination, exact counts, stable ordering, 50,000-row / 25 MiB / 1,000-page bounds,
  cancellation and fail-closed delivery remain. Reads are sequential, not a
  transactionally consistent database snapshot.

The exact new fields and parent relationships are independently recorded in
[projection-contract.json](staging-export/personal/projection-contract.json).
The underlying SQL is selected from the repository's pinned migrations, without
replaying backfills, Auth definitions, trigger installers or privileged RPCs.

## Source-locked schema and fixture package

`node scripts/prepare-staging-personal-export.mjs /absolute/new/directory`
assembles an owner-readable review package outside the repository. It creates no
connection and never applies SQL. The SQL adds 27 export tables and the `circles`
foreign-key dependency, gives `walks` its reviewed read projection, and creates
28 narrow authenticated SELECT policies/column grants. `circles` has no client
access. No INSERT/UPDATE/DELETE or table-wide SELECT grant is added. No existing
application record is updated, seeded or deleted. Existing helper functions,
release controls and unrelated relations must match the recorded baseline.

The SQL requires the staging project assertion `axlfbhiedcrefyffmfvs`, purpose
`a17-personal-export-v3`, operator `postgres`, exactly the three disposable fixture
accounts/profiles, no sessions, refresh-token or MFA rows, and the locked 43-relation
baseline. Auth/fixture tables are locked during the transaction. All release
controls must be off; application admins, cron and untrusted schema CREATE are
rejected. An already-applied or drifted schema fails. The project setting is an
operator assertion, **not proof of the connected project's identity**. Before any
hosted application, independently verify the selected project, actual connection,
current settings/catalog/rows and exact generated SQL digest.

The original catalog's foreign-key tuples were sorted only by local column.
V3 normalizes the full tuple `(column, target_schema, target_table, target_column)`
for both observed and expected metadata. Duplicate tuples remain counted. This
corrects PostgreSQL/PGlite tie ordering without dropping any checked constraint.
Historical catalog files and their hashes remain unchanged.

## Separate export-only device source

`src/stagingExport` is a separate entry. `scripts/build-staging-export-device.mjs`
compiles it without loading `.env`, ordinary app startup or the recovery build's
request policy. It uses the actual Privacy export screen with `exportOnly`, the
actual collector/sanitizers and the existing temporary-file disposal implementation.
Destructive screens and consent/link modules are replaced with disabled modules
only for this candidate. The original recovery builder, Codemagic configuration,
ordinary Supabase client and production settings are unchanged. The separately reviewed GitHub workflow now contains a default-OFF v3 client job; no workflow has run.

The candidate permits only:

1. A password grant for a pinned A/B/C disposable fixture account at the exact
   Staging V2 Auth origin (password is entered on the device, 20–256 characters).
2. Verification of that exact original bearer through Auth `getUser`.
3. The 48 reviewed export table reads plus the requesting account's membership
   reads, exact filters/projections/order/pagination, and self profile startup read.
4. Local-scope signout. The guard permits cleanup with the original bearer even
   after its local expiry check has blocked further reads.

Tokens live only in memory. Genuine refresh tokens are discarded before the SDK
receives its sanitized login response; session persistence, automatic refresh and
URL-session detection are off. A refresh request attempted internally by the SDK
is rejected before forwarding. The guard validates local JWT shape/claims, but
only provider Auth verification can establish that a signature is valid. It rejects
changed bearers, other accounts/origins, RPCs, writes, privileged endpoints, checkout,
global signout, redirects, unexpected shapes and oversized responses. Provider error
bodies are discarded and errors are fixed strings. Requests are bounded and serialized.
Alternative browser transports are disabled; CSP restricts connections to Staging V2.
No native HTTP bridge has been enabled. Native configuration still needs independent
inspection before any signed package could be approved.

Build the unsigned web candidate with a file containing **only** `publishableKey`,
`actorIds` (A/B/C UUIDs), and `sourceCommit`, never account passwords, bearer tokens
or server keys:

```sh
node scripts/build-staging-export-device.mjs --build-offline /private/config.json /new/output
```

The build makes no key-acceptance probe and starts no session. Its manifest explicitly
marks sourceCommit as an unverified input claim and records actual source/output
file hashes. The offline build uses synthetic configuration. It cannot connect to
real fixture accounts and is not installable as an iOS package. It must not be
uploaded or represented as a signed staging release.

## Qualification still required

The versioned expectation/fixture/provenance packet is now installed: all 1,072
original rows remain unchanged and 80 synthetic rows cover the 27 new export
tables. The original Run 17 evidence and provider sign-in history are preserved.
The independent 71-relation/value verification and migration-byte comparison pass.
No genuine v3 client run or native device result has been obtained.

Subsequent hosted checks must verify all 48 categories, child/parent isolation,
A/B isolation, shared C household data without A personal data, membership revocation,
provider pagination, session disposition, unchanged original rows and release flags.
Use a new receipt version and an exact-commit run approval; stored secrets and the
consumed Run 17 approval cannot authorize another workflow.

Before device qualification, verify the opaque publishable key belongs to V2,
match fixture IDs to genuine users, inspect the native bundle identifier and package,
disable native HTTP/remote navigation, compare packaged web hashes, and obtain
specific signed-build/internal-distribution approval. Test English/Spanish export,
actual file contents, share/cancel/failure, cache removal after completion and relaunch,
signout, account switching and unchanged original SOLAPATH app on the physical iPhone.
No offline browser or green workflow substitutes for those checks.

`push_devices` and `push_deliveries` remain service-restricted. This change grants
no new access to device tokens, installation IDs or delivery/provider metadata.
Protected-service export/retention decisions, community/third-party attribution,
device-only audio/media, older catechism orphans and complete-account inventory
coverage remain unresolved. Full A-17, full Stage A and production membership
release remain BLOCKED. A-03 awaits the provider-specific Edge rejection evidence;
A-14 retains only its previously qualified scope.

Official references reviewed for this candidate:

- https://supabase.com/docs/reference/javascript/initializing
- https://supabase.com/docs/reference/javascript/auth-signout
- https://docs.postgrest.org/en/stable/references/api/tables_views.html
- https://capacitorjs.com/docs/apis/filesystem
- https://capacitorjs.com/docs/apis/share
