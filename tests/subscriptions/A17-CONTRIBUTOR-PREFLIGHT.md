# Contributor export preflight — complete; four cases remain open

December 13, 2026 · 5:53 a.m. Central

Fresh read-only staging metadata confirms library_sources, source_batches, source_chunks and sources are all absent. This is not evidence that production has no contributor data. The preflight verifies every migration hash referenced by the existing four-case review and refuses changed source, missing/duplicate relations, wrong projects and inconsistent absence metadata. Even a present table or author column does not establish requester ownership.

| Relation | Attribution gap | Required implementation |
| --- | --- | --- |
| library_sources | verified_by is free text | Verified account-linked contribution/verification event; exclude license notes and peer reviewers |
| source_batches | reviewer_notes has no account key | Authorized subject resolution and redacted own-action summary |
| source_chunks | citation_metadata is unstructured attribution | Verified contributor link to the chunk; exclude licensed text and peer metadata |
| sources | author/publication_info are bibliographic | Verified contribution evidence independent of name matches |

Next implement a private, audited contributor-resolution path in an isolated fixture. Bind each decision to a verified requester, exact source record and source fingerprint, authorized reviewer, evidence reference and revocable decision. Requester-supplied mappings, names, current membership and mere table existence must not grant export access. A changed/deleted parent or revoked decision must fail closed. Keep raw evidence and reviewer identities out of the requester export. Historical unlinked material remains unresolved until evidence is reviewed; do not bulk backfill from author names.

Acceptance cases must cover requester A/B isolation, forged mappings, duplicate/conflicting provenance, stale source fingerprints, revoked/deleted parents, peer/license/body exclusion, missing tables and complete pagination. A real target-schema observation and hosted qualification are required before integration. No schema, grant, retention, app or TestFlight change occurred in this preflight. Build 312 remains the qualified baseline; all four contributor cases, the 69 other subject-response candidates, six store/provider scopes and 15 retention decisions remain open.

Run `node scripts/check-contributor-readiness.mjs tests/subscriptions/evidence/A17-CONTRIBUTOR-CATALOG-2026-12-13.json` and `node --test scripts/test-contributor-readiness.mjs`. Four focused tests pass. Evidence: [catalog](evidence/A17-CONTRIBUTOR-CATALOG-2026-12-13.json), [preflight](evidence/A17-CONTRIBUTOR-PREFLIGHT-2026-12-13.json). This is a metadata/provenance gate, not an implemented contributor export or full A-17 pass.
