# Contributor integration contract

December 13, 2026. Status: source declaration mapping reviewed; hosted adapters blocked by absent target relations. Offline evidence binding implemented. This is not a migration approval, complete production inventory or release qualification.

## Latest integration review

See ../A17-INTEGRATION-READINESS-REVIEW.md. Main-project metadata now verifies that all four source relations exist while staging lacks them. The reviewed main chunk cascade and absence of synthetic deleted_at fields require actual adapter work; the fixture must not be deployed directly. The next bounded implementation is requester communication-preference export.

## Earlier target observation

Read-only staging metadata at 2026-12-13T12:01:55.376655Z (6:01:55 a.m. Central), project axlfbhiedcrefyffmfvs, returned NULL from to_regclass for all four public relations below. No row contents were queried. Their absence cannot establish that no contributor information exists in production or external storage.

## Source adapter requirements

| Relation | Reviewed declaration | Account-link limitation | Required binding/dependencies | Excluded output |
| --- | --- | --- | --- | --- |
| public.library_sources | 20260819023731_phase6_library_rag_schema.sql | verified_by is text; author_id references bibliographic library_authors | Exact source ID, revision/fingerprint; catalog author relationship must never establish requester identity | license_notes, reviewer names, author identity |
| public.source_chunks | 20260819023731_phase6_library_rag_schema.sql | citation_metadata is JSONB without authenticated provenance | Exact chunk ID plus source_id and parent library_sources revision/existence; parent deletion cascades in declaration | text, unrestricted citation_metadata, peer identity |
| public.source_batches | 20260819032858_phase7_production_schema.sql | reviewer_notes is text; no authenticated contributor key or declared source-membership key | Exact batch ID/revision; any evidence asserting source membership needs independently verified membership, never batch counters | reviewer_notes and peer details |
| public.sources | 20260818023517_create_the_way_schema.sql | author and publication_info are bibliographic text | Exact source ID/revision; no name matching | unrestricted author/publication text and licensed content |

Declarations are under supabase/migrations. The existing contributor preflight validates hashes of all migrations listed for these cases in remaining-relation-review-v5.json. This table describes declarations; actual target columns, foreign keys, grants, RLS, policies and all dependency revisions must be inventoried when the target exists. Initial migration grants are not evidence of current hosted grants.

## Private evidence and reviewer contract

The offline candidate now requires a private evidence row matching subject account, exact relation and source ID, source fingerprint, authorized reviewer, contribution action and event time. Missing, mismatched or revoked evidence rejects resolution. Export rechecks the same binding and revocation, so revoking evidence also removes already approved attribution. The evidence table has no authenticated table grants and no requester write RPC. Decisions retain a foreign key to evidence for audit integrity.

The trusted provisioning adapter remains unimplemented: it must verify the account, validate documentary provenance, confirm the reviewer's current authorization and required MFA/session state, and write the exact immutable evidence binding. A private registry guarantees consistent references, not that asserted evidence is true. No original evidence or identity documents belong in an export or public Git evidence.

Current reviewer Boolean and account registry are synthetic test adapters. Do not map every church leader or bibliographic author to a contributor reviewer. The production role source and revocation policy require explicit verification against the actual administrative authorization implementation.

Evidence and decision binding immutability, irreversible revocation and audited replacement are implemented by lifecycle.sql in the fixture. Reviewer deactivation revokes existing evidence; reactivation does not restore it. Audit row DELETE/TRUNCATE is denied. These protections require verification under actual deployment roles and do not constrain a database owner who can disable triggers. A retention-approved disposal path is still needed; this fixture does not authorize indefinite retention. Raw evidence retention remains undecided. No automatic evidence collection, deletion or new retention period is enabled.

## Remaining gates

1. Verify actual target schema and private account/reviewer/evidence adapters. The four absent staging relations prevent hosted integration now; do not create invented tables to mark coverage complete.
2. Implemented offline: source changes, soft deletion and chunk-parent rebinding revoke affected evidence. Restoration does not restore that evidence. Exact parent topology and trigger coverage still require target verification. Physical deletion remains restricted by audit/dependency foreign keys.
3. Implemented offline: account-bound generation tokens, a shared lock during each page, invalidation on all fixture writes, private collector buffering and a final token/count recheck. Tests inject writes between pages and before final validation. Actual simultaneous writers, transaction isolation settings, final authenticated delivery and resource/timeout limits require hosted qualification.
4. Qualify hosted authenticated access, revoked sessions/reviewer/MFA, account isolation, source-parent mutation/deletion, evidence lifecycle and exact exported files. Then qualify device behavior if app export integration changes.

All four contributor cases remain open. Dependency invalidation and optimistic consistent collection now pass offline tests. Evidence/reviewer lifecycle enforcement now passes offline tests. Next: consolidate the complete candidate against hosted integration gates and advance remaining export coverage on relations that actually exist; hosted contributor target evidence remains unavailable. No trigger or collector has been deployed.
