# SOLAPATH · Staging continuity checks

December 19, 2026 · Regular Build 363 stays on its existing Sandbox settings. No signed app was built for this rehearsal.

## What passed

[The first Staging run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50499449784) ran 22 checks. [The second run](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50499800993) repeated them with four additional deletion checks on [this candidate](https://github.com/rodriguezdiego326-max/the-way-app/commit/ecbd9c934455de76953caeae2b4ae5c702c1dfb0). Both returned HTTP 200 with cleanup confirmed. The results overlap.

| Area | Observed behavior | Scope |
| --- | --- | --- |
| Ask | Two logins recalled their own prior chat in English and Spanish. The current chat, an archived title and the other account’s title were excluded. Withdrawing consent through the other login before the last permission read discarded the pending result. | Candidate retrieval handler, real Staging sessions and database reads, synthetic records. No external AI response or licensed source. |
| Family | A valid household invitation worked once. Revoked invitations failed. A separate invitation for paid sharing required acceptance by the recipient. Both accounts spent a single request independently. Revocation returned the recipient to Free with four requests left and left the purchaser at 49. | Real household and sessions. Eligibility and purchase rows were simulated inside a transaction forced to roll back. The limits are provisional. Ordinary users could not act as independent reviewers. |
| Export | Both accounts downloaded their own chat, message and Memory records while joined and after separation. The archived chat remained in the owner’s download. Cross-account requests failed. Sign-out ended one session and left the other active. | Standard version 1 export using the candidate adapter. No signed device or extended package was involved. |
| Deletion | The ended session was refused. Failure at the end of the data transaction preserved both exports. When the Auth step was deliberately interrupted, the first account’s profile, messages and Memory rows had already been removed. Retry completed removal, rejected the old login and preserved the peer’s download. | [Guarded handler adapter](continuity-close.ts) and the [installed SQL subset](staging-household-trial.sql). Actual Auth cleanup on disposable accounts. The fixture supplied the client and injected faults. The normal public endpoint and full procedure were not exercised. |

## Boundaries and reconciliation

The [packet generator](continuity-packet.mjs) limits the launcher to one signed job, matching branch, run, commit and short expiry. Only a fixed test can run. A client cannot supply an account ID or SQL. The temporary endpoint was returned to an authenticated HTTP 410 handler after each run. All ten other functions matched their preflight IDs, versions, update timestamps, verification flags and bundle digests.

[Compare preflight counts and digests](continuity-preflight.sql) alongside the [38-relation check](staging-reader-continuity.sql) before and after an authorized rehearsal. Use a quiet window. Stop on an unexpected account, active checkout, open Sandbox purchase window, failed cleanup or changed baseline. Keep digests and raw responses out of public logs.

Both runs returned to the original account, session, profile, chat, message, Memory, household, invitation, membership, review, seat and daily usage counts. All 2,212 tracked rows matched across 38 relations. A separate content comparison for chats, messages and memories matched around the second run. No marked test accounts remained. An independent monitor read was quiet and billing remained disabled.

## Release checks still needed

- Confirm the commercial content permissions, provider handling and daily plan limits. Verify the hosted Ask response and signed app against those decisions.
- Verify real paid sharing with approved independent review and an Apple-verified period. Prove alert receipt by the assigned operator.
- Qualify the complete deletion endpoint and all dependencies on the intended service. Fourteen direct dependencies including the deletion audit table and two related tables were absent from the Staging fixture. Confirm approved retention, backup and device handling.
- [The unsigned qualification](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50499069582) covered release packaging, Ask HTTP behavior, subscription logic and data recovery. The customer package checks used the recorded catalog and local build settings. Recheck current Apple terms, screenshots, support, accessibility and the signed customer build before submission.
