# Build 215 emergency pause — staging candidate only

No production deployment. Apply updated communication-audit-candidate.sql first, then communication-pause-candidate.sql in an isolated Build 214-compatible database. The latter fails atomically if the 15 inspected function definitions differ from the captured fingerprints. Quiesce administrative send workers before deployment; no new live email or push capability is added.

Design: default globally paused; shared row lock held through execution RPC transaction, exclusive lock for pause/resume. Claim RPCs return null when paused; other execution/arm/review RPCs fail closed. Disable operations, cancellation, withdrawal, consent revocation, unsubscribe, and outcome recording remain usable. Pausing/resuming clears old authorization flags, publication/push previews and unclaimed reservations; does not change opt-ins or touch transactional notification functions. Previously published content remains visible; provider sends claimed before pause may complete and outcome records must still be written. The new UI only invokes status and pause/resume RPCs. Resume requires live App Owner AAL2, explicit confirmation, observed generation and paused state; it enables no delivery by itself. Initial default pause does not create a fabricated administrator event; subsequent state transitions are logged as control-channel audit events. Existing duplicate constraints are preserved. Existing campaign plans and planning previews are retained; publication/push reviews must be fresh, legacy pilots require separate reauthorization. Status must be refreshed; unconfirmed or unavailable is not shown as paused.

## Required staging tests
- Check function fingerprints and original ACLs; confirm the 15 guards are installed and no unrelated RPC changed.
- Fresh install: global paused, all legacy controls disabled, reserved attempts blocked, claimed attempts untouched.
- Deny ordinary member, church admin, AAL1 and revoked owner sessions on both new RPCs; direct table/helper access denied.
- With paused state call all 15 protected paths directly, including stale preview, enabled flag and service claims; confirm no publication, owner send or rehearsal occurs. Disable/withdraw/cancel/revoke and read/outcome paths still work.
- Race reserve/claim and publication versus pause in two DB sessions. A transaction already holding shared lock may finish before pause returns; once pause commits new claims fail. Race resume/pause, stale generation rejected; after resume require fresh review/authorization and no stale reservation retry. Test lock ordering, timeouts and rollback.
- Verify single global audit event per state change, actor, UTC time, filters, paging and control rows without draft/revision. No private content.
- Verify welcome/reminders/security notifications and user consent unaffected. No real provider calls during test. Review service role edge paths and confirm no alternative sender bypasses claims.
- Run database advisors, lint/typecheck/build/iOS sync, localization and physical device checks before build bump.

Remaining: audit retention/failed transaction logging, private inbox and pilot event coverage, actor name lookup, staging runtime verification, duplicate-delivery regression, production migration generation and release. Status and review controls are candidate code, not effective in production.
