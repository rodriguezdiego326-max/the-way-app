# A-17 bounded hosted client checks verified; full qualification blocked

**December 12, 2026 — version 3 offline candidate:** The [personal-record and
export-device preparation](STAGING-EXPORT-PERSONAL-V3.md) adds 28 explicitly
projected categories (48 total), parent-ownership checks, a guarded schema package
and a separate memory-only export device entry. It has not been installed in
Staging V2, run with genuine sessions or signed for iPhone. Run 17 remains the
original version 1 result; all later expectations and approvals are separate.
Full A-17 and production membership release remain BLOCKED.

The three provider-created disposable users and 1,072 application fixture rows
are now verified in Staging V2. The [installation record](evidence/A17-FIXTURE-INSTALLATION-2026-12-11.md)
binds the reviewed source, exact SQL hashes, independent read-only verification
and before/after inventories. **No genuine client session, workflow or signed
build was created for this installation.** Only project
`axlfbhiedcrefyffmfvs` (SOLAPATH Staging V2) is allowed. A-17 and release readiness
remain blocked until the remaining privacy/device gates are independently qualified.

[Run 17](evidence/A17-RUN17-QUALIFICATION-2026-12-12.md) subsequently passed all
122 genuine client checks at `fb75fa9d950e9912d1c5eaff5f8e99be865f8978`. Its
original sanitized receipt and independently verified source, artifact, fixture
and session evidence establish a bounded listed-category result. All three
sessions were signed out; zero session/refresh-token rows remain. This does not
qualify complete-account/shared-adult exports, retention/cache or native delivery.

The subsequent [version 2 client/cache correction](evidence/A17-SHARED-CACHE-OFFLINE-2026-12-12.md)
is offline only. The hosted runner below still invokes version 1 deliberately;
its 122 cases and C's 16 exported rows must not be presented as version 2 coverage.
Version 2 retains 20 categories but would include four shared Family rows for C
in this fixture. A new reviewed expectation/transport/provenance procedure and
separate approval are needed before any live or signed-device qualification.
Validate historical evidence at its original source; do not update its hashes,
installation record, receipt or never-signed-in assertions to fit a later run.

The current fixture is already installed: **do not rerun its seed**. The
preparation/application instructions below describe the reproducible procedure,
not another operation to perform on these rows. The users have now signed in,
so the original fresh-user preflight cannot be replayed. Any later execution
needs a reviewed procedure and separate run approval. The
fixture's implementation source is `751bc2af256af25f19b08e12f4ff637c218d258c`;
retain a clean checkout at that source when using its existing private manifest.

## What the package provides

- Three real provider-user bindings: A owns household A, B owns an unrelated
  household, and C is an ADULT member of A's household without ownership. No
  App Owner, adult eligibility, subscription or billing authority is created.
- Explicit synthetic seed values for all 233 exported fields, including nulls,
  timestamps, language and guide completion. Expectations come from the static
  [row specification](staging-export/hosted/row-specs.json), not the exporter or
  a copied download. Nested private canaries have independent safe projections.
- 1,072 application rows across 24 tables. Expected exports are A: 1,024 rows
  (including 1,005 memories), B: 20 rows, C: 16 personal rows. C's four shared
  household categories are directly readable but intentionally omitted by the
  current owner-only collector. This is a documented scope gap, not a full pass.
- A guarded, atomic seed and separate read-only SQL verification. Both bind the
  pinned 43-relation catalog, authority functions, helper permissions and four
  disabled controls. Seeding requires exactly the three fresh confirmed users,
  zero sessions/refresh tokens/factors and no prior application data. Unexpected
  triggers, cron wiring, grants or records refuse the operation. The existing
  provisional `usage_limits` reference rows are left unchanged.
- **122 client cases** covering issued-bearer acceptance, exact exports,
  pagination, all applicable cross-account guesses, C's shared household reads
  and local sign-out. Safe independent reads continue after another check fails.
  Any failed or missing case blocks the runner.

The transport permits only password sign-in, `/auth/v1/user`, local sign-out and
bounded SELECT requests to the 20 export tables on the fixed V2 origin. No
refresh, registration, Auth Admin, RPC, Edge checkout or app-data write route is
available. It rejects redirects, malformed/ambiguous JSON, invalid UTF-8,
oversized responses and inconsistent Content-Range. Requests have deadlines and
bounded counts. An eight-minute monotonic budget stops new reads/sign-ins and
reserves one additional minute for bounded original-bearer sign-out. Passwords,
JWTs, refresh tokens, raw provider messages, user IDs,
emails and export records never appear in its receipt or console diagnostics.

The checked-in application collector/sanitizer execute through a bounded REST
adapter. Structural JWT checks are **not** signature verification: the genuine
password grant and subsequent Auth request must accept that original bearer.
The runner has no SDK refresh timer or credential storage. Its identity is fixed
per actor; it does **not** establish browser Auth-event delivery, account-switch
UI behavior, native save/share or physical-device success.

## Preparation before any live operation

Use a clean, reviewed commit on `codex/staging-v2-security`. The packager needs
three users created through supported Supabase Auth controls with these exact
disposable addresses:

| Actor | Address |
| --- | --- |
| A | `solapath-qualification-v2-a17-a@example.invalid` |
| B | `solapath-qualification-v2-a17-b@example.invalid` |
| C | `solapath-qualification-v2-a17-c@example.invalid` |

Use distinct strong passwords through the supported secure entry flow. Do not
send passwords in chat, copy them into source, invite/email these addresses or
create fake Auth users/session rows through SQL. Confirm the users without signing
in before seed preparation. Retrieve only their IDs for the private input file.
Do not reuse old A-03/A-14 identities or modify unrelated users.

Create a canonical pretty-printed JSON input with a final newline, outside the
repository, containing exactly `projectRef`, `actorIds` (A/B/C UUIDs), and `nonce`
(32 lowercase hexadecimal characters chosen for this fixture operation).
Then, using Node 22 and cached dependencies:

```sh
node scripts/prepare-staging-export-hosted.mjs \
  /absolute/private/input.json /absolute/private/new-empty-packet
```

The four outputs are `seed.sql`, `verify.sql`, `manifest.json` and `expected.json`,
with private file permissions. Existing outputs are refused. The packager does
not connect to Supabase, authenticate or apply anything. Review the generated
SQL, source/SQL hashes, actor bindings and expected counts before application.

The management operator must independently verify the V2 project identity, its
healthy state, API exposure (`public`, `graphql_public` only), maximum rows 1,000,
disabled Auth hooks/security notifications, and the existing schema. The SQL
deliberately requires caller-supplied local settings:
`solapath.staging_project = axlfbhiedcrefyffmfvs` and
`solapath.staging_purpose = a17-hosted-listed-v1`. Caller settings are assertions,
not identity proof. Bind the management tool's actual `project_id` separately.

For a separately reviewed management operation, compose one transaction from
the fixed settings and the packager's `body`; do not nest its standalone BEGIN
inside another transaction. Use SQL execution for this DML fixture operation,
not the migration-history tool. Record the exact composed query hash separately
from the standalone file hash. Run `verify.sql` read-only with the same verified
target/settings before and after qualification. Its output is only a fixed
classification and aggregate user/session/token-row/factor counts. Token-row
counts do not by themselves prove revocation; review session state separately.

## Deliberate client run — not authorized by this document

The local CLI still refuses GitHub Actions and requires a clean checkout, its
actual HEAD matching the manifest and `SOLAPATH_A17_REVIEWED_SHA`,
and the explicit opt-in value
`SOLAPATH_A17_ALLOW_LIVE=I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS`.
These controls prevent accidental invocation; they do not replace user approval.

The later [secure CI handoff](STAGING-EXPORT-CI-SETUP.md) adds a separate,
explicitly gated entry in the existing manual workflow. It requires three
individual password secrets, a private non-credential fixture binding, the exact
reviewed SHA, first dispatch attempt and fresh independent preflight. It has
completed the separately approved Run 17. That approval does not permit a rerun.
Never unset `GITHUB_ACTIONS` to bypass the local boundary.
The historical installation packet remains paired with its original local source;
the CI adapter reconstructs the same fixture at the newly reviewed commit and
requires all installed SQL/expectation hashes to match.

Supply the credential JSON only through a secure local environment entry as
`SOLAPATH_STAGING_EXPORT_CONFIG_JSON`. It must be canonical pretty-printed JSON
with a final newline and exactly:

- `projectRef`: the fixed V2 ID.
- `preflight`: `checkedAt`, `apiSchemas`, `maxRows`, `fixtureValuesVerified`,
  `controlsDisabled`, `securityNotificationsOff`, `authHooksAbsent`. The first
  value is a timestamp no more than 15 minutes old; schemas/row cap must match
  the observations above and all four booleans must be true.
- `accounts`: A/B/C, each containing only the fixed `email` and its distinct
  `password` (20–256 characters).

Preflight values are operator attestations, not cryptographic proof. Preserve
the independent management evidence; a forged JSON file cannot close a gate.
After the concrete packet and live operation are approved:

```sh
node scripts/run-staging-export-hosted.mjs \
  /absolute/private/packet/manifest.json /absolute/private/new-receipt.json
node scripts/check-staging-export-hosted-receipt.mjs \
  /absolute/private/new-receipt.json
```

The output file is reserved before network access and cannot overwrite a previous
receipt. The secret environment value is removed before source checks, and Git
subprocesses receive a restricted environment. Local sign-out is attempted for
retained valid fixture sessions; an expired bearer is never refreshed to force
cleanup. Accounts and secrets are not deleted automatically.

A successful client run reports `client_checks_passed`; all full-A-17, Stage-A,
device and production flags remain false. Both CLI tools return nonzero for a
blocked result. Verify source identity, actual execution provenance, receipt
contents and the independent post-run inventory before accepting even the bounded
client result. A green command or fabricated/mocked receipt is insufficient.

## Evidence still required

The [offline validation record](evidence/A17-HOSTED-PREPARATION-2026-12-11.json)
distinguishes simulated provider responses and PostgreSQL 19/PGlite checks from
the installed PostgreSQL 17.12 environment. The later fixture installation
verifies database state under management authority; it does not prove ordinary
client authorization. Run 17 now verifies the bounded A/B/C HTTP cases through
the actual collector and provider. The [iPhone sequence](STAGING-EXPORT-RUNBOOK.md) still
requires an approved signed V2 candidate, English/Spanish file save and reopen,
share cancellation/retry, sign-out/account switch and cache lifecycle checks.
Broader account-data/shared-adult scope and retention remain open.

Provider semantics checked for this implementation:
[PostgREST pagination and exact count](https://docs.postgrest.org/en/stable/references/api/pagination_count.html),
[Supabase password sign-in](https://supabase.com/docs/reference/javascript/auth-signinwithpassword),
and [client initialization/refresh options](https://supabase.com/docs/reference/javascript/initializing).
The runner uses explicit HTTP and never initializes an auto-refreshing SDK client.
