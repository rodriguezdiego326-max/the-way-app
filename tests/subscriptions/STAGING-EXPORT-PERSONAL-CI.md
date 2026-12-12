# A-17 v3 controlled qualification

The v3 package extends the existing Run 17 fixture without changing its 1,072
application rows or resetting provider sign-in history. It adds 80 synthetic
records in 27 new export tables; a 28th new table is an empty inaccessible foreign
key dependency. The current collector lists 48 categories. Neither this scope
nor a green workflow establishes full account export or release readiness.

## Installation and review

`prepare-staging-personal-hosted.mjs INPUT BASELINE SOURCE_COMMIT OUTPUT`
builds an owner-readable directory outside the checkout. Input is the existing
private A/B/C fixture binding, never passwords. The independent baseline contains
only original-row hashes/counts and synthetic walk fields. The generator verifies
the original installation's exact seed/verification/expected-value digests and
source-locked schema, then prepares atomic `apply.sql`, read-only `verify.sql`,
manifest, baseline and independent expected values (combined and per actor).
It makes no network call and never applies SQL itself.

Application requires independently verified Staging V2 project identity, the
original read-only fixture verification, the exact reviewed SQL digest, zero
sessions/refresh-token/MFA rows, all controls OFF and no privileged fixture.
The transaction locks Auth and existing fixture tables, checks identities and
prior genuine sign-in history, checks whole-row fingerprints, adds the source-
locked schema/column grants, inserts only synthetic application rows and verifies
all 71 relation definitions plus values before committing. Any drift aborts the
transaction. Reapplication fails. No Auth row, original application row, credential,
trigger, background job or production setting is modified.

The exact private packet is rehearsed against local PostgreSQL with synthetic
Auth and copied synthetic application data before hosted application. This is
DDL/fixture evidence, not genuine provider Auth evidence.

## Live run boundary

Use the existing `staging-expired-token.yml` workflow at the exact reviewed
`codex/staging-v2-security` commit, attempt 1 only. The isolated branch matches
no automatic trigger. Select only `run_staging_a17_personal=true`; leave the old
A-17, A-14 and expiry switches false. Set `a17_reviewed_sha` to the full committed
SHA and provide fresh sanitized `a17_preflight_json`. Approval for Run 17 does not
authorize this run. No workflow has been launched by this preparation.

The existing four secrets remain sufficient:

- `SOLAPATH_STAGING_A17_FIXTURE`: existing private A/B/C binding and nonce.
- `SOLAPATH_STAGING_A17_PASSWORD_A`, `_B`, `_C`: separate existing passwords.

Do not paste passwords into inputs, chat, command lines or this repository. The
runner consumes the secrets in memory only. It allows exactly three password
grants, original-bearer Auth verification, reviewed public-table reads and three
local signouts. Refresh, privileged APIs, RPCs, billing, checkout, production,
redirects, writes and unbounded or unexpected projections are rejected.

The preflight must be at most 15 minutes old and independently establish:
three confirmed **previously signed-in** users with the reviewed identities,
three email identities, zero sessions/refresh-token rows/MFA/App Owners/adult
eligibility, exact fixture values/catalog, all controls OFF, public plus
graphql_public API schemas, max_rows 1000, security notifications OFF and no
Auth Hooks. `fixtureRecordSha256` must hash the committed v3 installation record.
The runner never changes sign-in history to satisfy the historical fresh-user
preflight. Preflight is an operator attestation; it is not independently fetched
by the unprivileged runner and must be reconciled after execution.

There are **288 required checks**. A/B/C exports must match independently
projected values, including 1,052/48/48 rows respectively. A must cross the
1,000-row server pagination cap. All foreign personal and unrelated-household
reads must be empty; C must receive A's allowed shared Family/catechism rows.
Safe independent checks continue after a failed category. Every required case
and local signout must pass, or the overall result remains blocked.

Only a sanitized receipt is uploaded, for seven days. The checker
`check-staging-personal-ci-receipt.mjs` verifies exact schema, all cases, counts,
source identity, execution identity and the installation-record hash. Independently
verify the original downloaded artifact, workflow source and post-run schema,
fixture, sign-in timestamps, zero sessions/refresh tokens and controls. No receipt
alone sets fullA17Pass, fullStageAQualified, deviceQualified or productionReleaseReady.

## Device and remaining scope

Use the separate export-only candidate described in
[STAGING-EXPORT-PERSONAL-V3.md](STAGING-EXPORT-PERSONAL-V3.md). A signed iPhone
candidate still requires a reviewed native package and controlled distribution;
the web build is not installable. Test A/B/C English/Spanish export/share,
cancellation, local signout, account switching, interrupted delivery, temporary
file cleanup and foreground recovery. Compare actual exported bytes with the
per-actor expected file using `check-staging-personal-export-file.mjs`. A file match
alone cannot establish where the file was generated or that a device delivered it.

Protected service records, community/third-party information, orphan legacy
catechism, local media and retention policy remain separate unresolved scope.
Never change broad table grants to make those categories appear in a client file.
