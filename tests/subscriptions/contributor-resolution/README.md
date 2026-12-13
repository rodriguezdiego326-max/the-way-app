# A-17 private contributor resolution — isolated candidate

December 13, 2026. This executable SQL prototype is an offline test fixture, not a deployable migration or a completed contributor export integration. Build 312 remains unchanged.

An active private reviewer can record attribution for an existing synthetic account and exact source record, bound to its SHA-256 JSONB fingerprint. Each decision records reviewer, private evidence reference, action, event time and decision time. Revocation preserves the audit record. Ordinary authenticated accounts cannot read or mutate the private tables, create resolutions or revoke decisions. Export identity comes exclusively from auth.uid(), with no subject parameter. Output allows only source kind, action and event time.

Export eligibility requires an active reviewer, unrevoked decision, existing nondeleted source and unchanged fingerprint. A changed source or soft deletion hides the attribution. Physical source deletion is restricted by the audit foreign key. A revoked decision can be superseded by a new reviewed decision; duplicate active decisions fail. Evidence references must match a private registry binding; documentary truth still depends on trusted review. Missing, mismatched or revoked evidence is rejected, and export rechecks it. No free-text/name matching or automatic historical backfill occurs.

## Verification

Run `node --test tests/subscriptions/contributor-resolution/test.mjs scripts/test-contributor-readiness.mjs`.

Result: **12 passed, 0 failed** (eight candidate SQL tests and four existing preflight tests). Focused ESLint passed. SQL ran in the repository's PGlite 0.6.1 dependency. Tests cover account isolation, audit binding, duplicate decisions, private table access, unauthorized resolution/revocation, anonymous access, invalid accounts/pages/fingerprints, changed and soft-deleted sources, revoked decisions, disabled reviewers, strict output projection, all four source kinds and exact deterministic pagination over 1,005 synthetic records.

## Integration gates and limitations

- Accounts, reviewers and source_records are synthetic adapters. The test auth.uid() stub uses a test-controlled claim; this does not qualify real JWT/session validation, reviewer authorization or MFA.
- The private evidence registry is implemented in the fixture; provisioning must be wired to an approved private evidence process. This prototype does not establish the truth of reviewer assertions or define evidence retention.
- Fingerprints cover the complete synthetic JSONB source body. Real adapters must enumerate source and parent dependencies; this fixture does not qualify the production parent graph.
- Restoring the exact source body or reactivating its reviewer restores eligibility for an otherwise active decision. If permanent invalidation is required, integrate monotonic revision/revocation policy before deployment.
- Each export_page call has a consistent SQL snapshot. Separate pages are not one atomic snapshot under concurrent changes. The 1,005-record test validates a stable dataset, not concurrent pagination.
- Private evidence, record IDs, reviewer identities, fingerprints, license notes and licensed body are excluded. No claim is made that these three export fields alone satisfy the eventual subject-response contract.
- No hosted SQL, app export route, iOS package, retention policy or production configuration changed. All four contributor cases remain unresolved; historical unlinked data stays unresolved.

See INTEGRATION-CONTRACT.md for the reviewed source mappings, fresh absent-target evidence and trusted evidence/reviewer requirements. Next: implement dependency revisions and a complete export snapshot offline; actual target adapters and hosted authorization tests remain blocked by absent relations. Do not install invented source tables solely to manufacture coverage.
