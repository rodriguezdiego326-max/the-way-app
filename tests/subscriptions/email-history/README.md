# Requester email enrollment and unsubscribe-test export candidate

December 13, 2026. Separate branch `codex/a17-email-history-export`. Offline candidate only; no production or staging writes, no Auth login, email, enrollment, token issuance, consent change or purge.

Read-only metadata at 07:18:40 Central confirmed both private tables exist in the main project, with profile_id primary keys and Auth cascade foreign keys, RLS, no policies or user triggers and only postgres explicit grants. Both tables are absent from staging. No user rows or secret values were read.

The projection exposes only the requester's retained enrollment dates (enrolled_at, revoked_at) and unsubscribe-test dates (issued_at, expires_at, used_at). Null remains null and missing rows remain empty arrays. Each source retains at most one record per profile, so this is **not complete historical enrollment or unsubscribe activity**. It does not infer present consent or current address validity from timestamps. Token hashes, address hashes, generation IDs and profile IDs are excluded.

The no-argument private function requires matched subject, authenticated role claim, non-expired JWT, active owned session, and an existing non-banned/non-deleted/non-anonymous user. Raw tables stay unavailable to client roles. Five PostgreSQL test groups exercise exact A/B/C results, malformed/expired claims, revoked sessions/account restrictions, mutation canaries and row preservation, and direct-table/foreign-argument denial. These are synthetic offline Auth adapters, not hosted authentication evidence.

Next: prepare a staging installation against the retained v8 baseline; install only these two inert synthetic relations and the scoped export function/wrapper; run independent catalog/row/session preservation checks and genuine authenticated A/B/C qualification. Then integrate a strictly validated response into the full collector and qualify complete delivery. No communication dispatch functions/triggers are copied. Keep the qualified v8 signing branch unchanged.

Source contracts and metadata are recorded alongside the SQL. Actual hosted-role, provider, concurrency, full-app and device checks remain open. This does not close either subject-response candidate at delivery scope or approve a retention period.
