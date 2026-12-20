# SOLAPATH · Circle invitation and session guard (private review candidate)

December 20, 2026 · Milestone 4 and associated access / Family continuity.

## Actual regular hosted aggregate checks

- 1:34:41 p.m. Central: 3 circles with distinct owner IDs absent from both profile and Auth. One circle has exactly one surviving active non-owner member. Its membership is not to be altered. No current owner role exists.
- There are **two unused/unrevoked/unexpired invitation rows in one different orphan circle**, both from the missing owner; neither inviter has an active login. Neither is on the survivor's circle. One other ownerless circle has neither member nor open invitation. No accepted invitation history or linked accountability/encouragement rows in these three circles. The earlier report counted circles with an open invitation, not individual invitation rows; this is a more precise count, not evidence that a new invitation was created.
- Both open invitation rows are below capacity and would be denied by the reviewed current-owner predicate. No actual invite code, title, member identity, text, invitation preview or acceptance was retrieved or executed.
- Live regular preview and acceptance definitions match the two historical repository migration function bodies after whitespace normalization. The old versions check caller UID, syntax, invitation lookup, capacity and lifecycle but lack current owner and active session checks. This is a source-observed access-control gap, not proof that an invitation was used. Direct authenticated INSERT/UPDATE is denied on circles, circle_members and circle_invitations; all three have RLS enabled.
- Current function owner is postgres, fixed empty search_path, SECURITY DEFINER, authenticated and service_role execute (both explicit), no PUBLIC or anon execution. Preserve grants in this narrowly scoped candidate; the new live-session check still denies callers without an active session. This differs from the broader v19 proposed client-only grant tightening; review service callers before changing ACL. Exact regular-body-and-ACL read-only preflight passed.

## New candidate

Review-only SQL replaces only the two existing RPC definitions; no stored-row updates, no invitation revocation, no owner appointment, no new grant, no changes to public checkout. It preserves original statuses and the single-use capacity rules for eligible active owners and callers. It requires a valid session ID in the JWT, matching active auth.sessions row, profile and active Auth identity; it checks the current owner, OWNER membership, inviter identity and active owner account. Accept serializes on Auth identities before the invitation/Circle, locks caller session, and rechecks the session deadline before writing. Preview withholds invalid/ownerless metadata. Existing members retain stored membership and may continue normal reads; an ownerless invitation is invalid even if the viewer is a member.

Both forward-review.sql and restore-review.sql finish with ROLLBACK. They are not production deployment instructions. The forward file pins the exact live function bodies and ACL; the restore file refuses to overwrite a function that differs from this candidate. A later authorized deployment needs actual test coverage of the intended hosted service and real verified user JWTs, separate service caller review, two-connection race tests with the new session lock, transaction and rollback confirmation, approval of the wider retention/ownerless-group disposition, and a source-pinned signed app check. Do not use the historical invitation records for testing. Never open a real link, automatically claim an orphaned group or expose its content.

## Verification

- Staging V2 PostgreSQL temporary-schema synthetic rehearsal: 46 passing assertions, exactly one successful valid invitation acceptance, surviving member unchanged. Tested missing, malformed, mismatched, expired and removed sessions; banned/deleted/profile-less callers; anonymous and malformed invite rejection; both ownerless cases, owner without role, former inviter, no unauthorized write, preserved revoked/expired/full/already-member/used statuses, valid acceptance and replay rejection.
- The rehearsal substitutes pg_temp synthetic tables and mock UID/JWT functions into the exact candidate code; no live auth accounts or public customer tables accessed by the rehearsal. Single connection and rolled back; this does not prove hosted gateway JWT rejection, actual Auth revocation, real cross-connection lock waits with the new guard, or function ACL under real users.
- Existing v19 isolated 15 overlapping account closure cases remain separate; this newly introduced active-session guard must be integrated and requalified, not assumed part of the previous 2,303 test passes.
- Production definitions and real records unchanged. No deployment, Apple API activity, signing, external message or paid run. No physical device required for this qualification.

## Source provenance

Original repository migration files: 20261109220041_build144_preview_reports_full_circles.sql and 20261109215925_build144_circle_connections.sql at candidate 80b44c295de069acc70e08297f1e6b709870725e. Historical v19 proposal: tests/subscriptions/release-host/customer-closure/circle-owner-local.mjs; previous concurrency artifact: tests/subscriptions/release-host/CONCURRENT-ACCESS-363.md.

