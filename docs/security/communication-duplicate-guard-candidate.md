# Build 215 — duplicate delivery candidate

Not deployed. Production read-only aggregate inspection before authoring found 0 unresolved owner attempts and 0 overlapping keys. Recheck in staging and before eventual deployment. Install after the audit and pause candidates, with administrative workers quiesced. Existing per-revision constraints and no-send production locks remain intact.

## Added
- Private RLS-enabled guard with unique owner/draft/channel. An unresolved reserved, attempting or unknown attempt prevents another reservation even through another language, revision or plain/branded email path. Different channels and truly different draft IDs are not content-deduplicated.
- Trigger acquisition is transactional and uses a unique key rather than a check-then-insert race. Existing attempt identities cannot be changed and state transitions cannot resurrect terminal attempts. Accepted, failed (as defined by the existing provider code) and blocked release the guard; unknown remains locked. Pause clears unclaimed reserved rows via blocked transition, but never falsely resolves claimed attempts. No automatic timeout/retry or user-facing override. A stuck attempting/unknown row needs investigation and a separately designed audited reconciliation procedure. This is an intentional conservative restriction, not a provider exactly-once guarantee.
- Same-result database recording is idempotent; conflicting outcome writes are refused. Service role only. Existing history and audit events are retained. Edge responses no longer infer a confirmed blocked result solely from a missing claim, and bilingual UI warns against retrying via other revision/language/mode.
- Existing in-app per-plan and per-recipient uniqueness, owner inbox uniqueness, push rehearsal review uniqueness, live-session checks and mailing-address requirements preserved. No bulk delivery or future production send capability implemented.

## Required staging checks (not executed)
1. Verify guard RLS, table/function grants, existing uniqueness constraints and no client direct writes.
2. Simultaneous reservations for same draft, different languages/revisions and plain/branded email in separate sessions: only one unresolved reservation commits. Same revision retries must not call provider; failed guard insert rolls back source and audit. Check RR isolation serialization errors fail safely.
3. Test transitions reserved→attempting→accepted/failed/unknown and reserved→blocked. Guard retained for unknown, released only for accepted/failed/blocked; never resurrect terminal attempt. Confirm already recorded same-result RPC returns true without extra event; conflicting result false.
4. Pause while reserved: blocks row and releases guard, with new authorization required after resume. Pause while attempting: guard remains, outcome recording still possible. Test concurrent result and pause for lock-order errors.
5. Mock provider calls with timeout, crash after claim, database result-write timeout, duplicated edge requests; no automatic provider retry. Missing claim is unconfirmed, not necessarily blocked; history is authoritative.
6. Test migration conflict with synthetic overlapping historical attempts, transaction rollback and initial guards on preexisting unresolved rows.
7. Test one in-app publication per plan and one receipt per recipient, repeated push rehearsal review, owner-inbox replay, bilingual UI and existing permission/consent controls.
8. Verify no production sends, transactional notifications unaffected, no sensitive data in guard/audit, security advisors, lint/typecheck/build/iOS sync before build number change.

Limitations: no content matching across newly created draft IDs; no actual production recipient send ledger because no production external sender exists. Unknown/attempting outcomes require a separately designed reconciliation mechanism before enabling such delivery. The current stage is a code candidate, not proof of runtime behavior.
