# A-17 private contributor resolution — isolated candidate

December 13, 2026. This executable SQL prototype is an offline test fixture, not a deployable migration or a completed contributor export integration. Build 312 remains unchanged.

An active private reviewer can record attribution for an existing synthetic account and exact source record, bound to its SHA-256 JSONB fingerprint. Each decision records reviewer, private evidence reference, action, event time and decision time. Revocation preserves the audit record. Ordinary authenticated accounts cannot read or mutate the private tables, create resolutions or revoke decisions. Export identity comes exclusively from auth.uid(), with no subject parameter. Output allows only source kind, action and event time.

Export eligibility requires an active reviewer, unrevoked decision, existing nondeleted source and unchanged fingerprint. A changed source or soft deletion hides the attribution. Physical source deletion is restricted by the audit foreign key. A revoked decision can be superseded by a new reviewed decision; duplicate active decisions fail. Evidence references must match a private registry binding; documentary truth still depends on trusted review. Missing, mismatched or revoked evidence is rejected, and export rechecks it. No free-text/name matching or automatic historical backfill occurs.

## Verification

Run `node --test tests/subscriptions/contributor-resolution/test.mjs scripts/test-contributor-readiness.mjs`.

Result: **17 passed, 0 failed** (13 candidate SQL/collector tests and four existing preflight tests). Focused ESLint passed. SQL ran in the repository's PGlite 0.6.1 dependency. Tests cover account isolation, audit binding, duplicate decisions, private table access, unauthorized resolution/revocation, anonymous access, invalid accounts/pages/fingerprints, changed and soft-deleted sources, revoked decisions, disabled reviewers, strict output projection, all four source kinds and exact deterministic pagination over 1,005 synthetic records.

## Integration gates and limitations

- Accounts, reviewers and source_records are synthetic adapters. The test auth.uid() stub uses a test-controlled claim; this does not qualify real JWT/session validation, reviewer authorization or MFA.
- The private evidence registry is implemented in the fixture; provisioning must be wired to an approved private evidence process. This prototype does not establish the truth of reviewer assertions or define evidence retention.
- Fingerprints cover the complete synthetic JSONB source body. Real adapters must enumerate source and parent dependencies; this fixture does not qualify the production parent graph.
- Source/body/deletion changes and parent-binding changes now revoke affected evidence through consistency.sql triggers. Content restoration does not un-revoke it. Reviewer deactivation still hides attribution; reactivation can restore eligibility if evidence was not revoked. Privileged evidence writes are trusted fixture setup, not an implemented immutable production provisioning API.
- export_checked_page binds an opaque generation token to the actor, holds a shared generation-row lock while reading, and rejects changed generations on continuation. All fixture-table writes advance the generation, including unrelated users, so retries can be conservative. Direct authenticated access to export_page is revoked. collect.mjs buffers privately, checks exact counts/projection and rechecks the generation before returning the complete result. This is optimistic validated collection, not a persisted database snapshot. Mutations after final validation are outside its boundary; hosted session recheck and final file delivery remain unimplemented.
- Private evidence, record IDs, reviewer identities, fingerprints, license notes and licensed body are excluded. No claim is made that these three export fields alone satisfy the eventual subject-response contract.
- No hosted SQL, app export route, iOS package, retention policy or production configuration changed. All four contributor cases remain unresolved; historical unlinked data stays unresolved.

See INTEGRATION-CONTRACT.md for the reviewed source mappings, fresh absent-target evidence and trusted evidence/reviewer requirements. Dependency invalidation and optimistic consistent collection are implemented offline. Tests include source restoration, missing/changed parent, token reuse across accounts, intervening writes, exact 1,005-row collection, second-page revocation, final-check revocation, malformed/truncated pages and excluded content. These are sequentially interleaved PGlite tests, not multi-connection hosted concurrency proof. Next: qualify trusted reviewer/evidence lifecycle adapters offline, then verify actual target adapters and hosted authorization/concurrency once the source relations exist. Do not install invented source tables solely to manufacture coverage.
