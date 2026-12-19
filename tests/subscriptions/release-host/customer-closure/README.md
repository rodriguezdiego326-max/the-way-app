# SOLAPATH customer account closure and Ask readiness

December 19, 2026 · Central time · [Candidate source](https://github.com/rodriguezdiego326-max/the-way-app/tree/55f0213b9f66031e9f31ffdc73e6d4b076ee3f29)

## Decision

Keep customer checkout paused. Do not install the Staging schema on the regular service. The experiment used temporary databases, real local Auth and Edge requests, a simulated AI response and simulated paid periods. No phone or Apple account participated.

## Results and repeatable checks

| Work area | What passed | Remaining proof |
| --- | --- | --- |
| 2 · Ask | [63 client calls, 21 accepted](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50501693017) plus a separate revoked login. A re-invited adult had two uses left. One was spent, withdrawal of AI consent from another login prevented further spending, and after renewed consent one of two competing requests succeeded. Both logins showed zero. | Approve limits, source rights and provider handling. Compare the hosted counter to the signed app. |
| 3 · Family | The purchaser kept all 11 fixture uses while the additional adult used a separate seven-request test allowance. Removing access preserved history and the additional adult's independent Personal Plus purchase. The [counter and alert tests](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50502289956) passed. | An Apple-verified period, approved eligibility process, alert acknowledgment and a live operational recovery exercise are outstanding. |
| 4 · Deletion | [Customer handler and recovery](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50502068391) passed in disposable stacks. Sign-out won a real database race. A failed audit rolled back. An interrupted Auth deletion succeeded on another active login. Both download versions rejected stale results. Restore excluded closed accounts and matched survivor bytes. | The intended hosted route, approved retention, durable external erasure record and signed device cleanup are outstanding. |
| 6 · App Store | [20 catalog checks and 78 Swift cases](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50502289956) used historical or synthetic evidence. Both unsigned package versions rejected 15 invalid variants apiece. | Obtain current Apple evidence for all four offers, localization and review images, confirm contact delivery and reviewer access, and verify the signed customer build. |

## What the read-only comparisons found

The regular and Staging V2 databases have different starting points. At 9 a.m. the [deletion inventory](../deletion-catalog.mjs) found all 59 direct and three related tables on the regular service. All 72 required fields matched. The deployed routine failed the exact body fingerprint. Comparing the 88 nonempty lines after trimming each line showed no further difference. Retain the strict check until the installed definition has been reconciled.

- The [link check](../deletion-links.mjs) matched 11 of 16 relationships on the regular service. The differences are the daily counter, purchaser and recipient seat references, the two-column chat owner reference and the profile reference for rate limits. The existing deletion procedure also removes counters directly by text identifier. A difference here does not establish that an erasure failed.
- The [chat comparison](../ask-ownership-preflight.sql) found consistent current owners in both projects. Only Staging had the two-column owner key and matching foreign key. Neither had the atomic chat-start routine.
- The [rate comparison](../ask-rate-compatibility.sql) returned five compatible records out of six on the regular service. One identifier was outside the UUID format. No duplicate keys, other endpoints or invalid balances were reported. Staging had no rows. Regular counters store two decimal places, compared with six in the test schema. Keep the original records intact. Establish the origin and retention requirements of unmatched counters before migration. Avoid guessing an owner, converting all identifiers to UUIDs or resetting balances.
- The [Ask catalog](../ask-service-readiness.sql) flagged regular client grants on audit, usage, request counters and three citation tables for review. This result compares privileges with the candidate. It does not demonstrate customer access to any particular row. Verify other consumers and row policies before narrowing permissions.
- Staging matched all 16 relationships but lacked 14 direct tables, two related tables and the full deletion routine. Neither service had the session-bound deletion route. At 8:59 a.m. the Staging watch was quiet, with billing disabled, no new reviews and no expired leases.

## Customer handler and rollout order

The [candidate handler](index.ts) uses the verified bearer identity and the session from that same token. It requires an explicit true result from [the paired SQL](session.sql) before attempting to remove the Auth user. The public function runs as its caller. Only the service can reach the private operation, which locks the user and the session while executing the existing data deletion. A session removal committed before this check blocks erasure. After the data transaction commits, Auth removal is a separate step. A failed Auth step can leave a daily count tied to the login until retry. Two successful data commits on retry can leave two minimal audit events. These are not counts of unique customers.

1. On an isolated copy, verify the underlying deletion function, ownership, foreign keys, service permissions and caller inventory. The SQL creates a dedicated schema and revokes direct service access to the old function. Do not apply it independently of the matching handler.
2. Test the pair with public access restricted to disposable accounts. Check login expiry, profile and household continuity, audit rollback, Auth interruption, both exports and survivor restore. Confirm the legacy function cannot be called through the service role. Keep Staging's fixture-only handler separate.
3. Before a hosted cutover, identify any other callers of the old routine. Prepare a coordinated rollback of handler and grants using the prior reviewed versions. Keep the new route unavailable during a mismatch. Never restore deleted private data to reverse a software change.

### Isolated reproduction

Use the existing one-use GitHub-hosted test runner with the pinned CLI and dependencies. These are two separate jobs with fresh databases. The [prior fixture path](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50501846769) remains available when the customer option is unset.

```sh
SOLAPATH_CUSTOMER_CLOSURE=1 bash tests/subscriptions/release-host/ask-local-auth.sh deletion
SOLAPATH_CUSTOMER_CLOSURE=1 SOLAPATH_COMBINED_TEST=1 SOLAPATH_RECOVERY_TEST=1 bash tests/subscriptions/release-host/ask-local-auth.sh export
```
