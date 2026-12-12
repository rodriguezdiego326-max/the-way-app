# A-14 approved application cleanup — December 11, 2026 Central

**Follow-up: final Auth/secret cleanup is now independently verified.** See the
[closure record](A14-CLOSURE-2026-12-11.md). The application-time observations
below and their original JSON remain a historical snapshot.

**The approved seven-row application cleanup is committed and independently
verified. Auth accounts, profiles, MFA resources, secrets and the staging project
remain intact. Full operational closure still requires owner-controlled Auth
and secret cleanup.**

The owner approved the exact scope after review of commit
`5154d65b2cc8c2a1c10566bf0daa73eb9cfcdd4c`. The connector independently confirmed
SOLAPATH Staging V2 `axlfbhiedcrefyffmfvs` was ACTIVE_HEALTHY. Fresh read-only
preconditions and inventory passed at `2026-12-12T02:51:03Z`. Source hashes and
the original [Run 16 receipt](STAGING-A14-RUN-48916192693/receipt.json) and ZIP
hashes were rechecked before deletion.

| Application fixture | Before | After |
| --- | ---: | ---: |
| Pending adult review requests | 2 | 0 |
| Reviewer APP_OWNER registry entry | 1 | 0 |
| OWNER memberships | 2 | 0 |
| Synthetic households | 2 | 0 |
| **Total approved rows** | **7** | **0** |

The [exact applied SQL](A14-CLEANUP-APPLIED-2026-12-11.sql) is an archival execution
record. It differs from the reviewed source only by the three transaction-local
review-context settings and changing its final ROLLBACK to COMMIT. All identity,
state, dependency, release-control, affected-row-count and rollback guards were
retained. One application attempt succeeded; no retry or broad deletion ran.
The reusable [source](../staging-a14-cleanup.sql) still defaults to ROLLBACK.

Separate read-only queries after the transaction independently confirmed the
committed state at **2026-12-12T02:52:13.606724Z** (December 11, 8:52 p.m. Central).
The [sanitized evidence JSON](A14-CLEANUP-APPLIED-2026-12-11.json) preserves the
before, transaction and after results.

| Preserved or excluded resource | Verified after cleanup |
| --- | --- |
| Auth users, identities, profiles | 2 each; both expected accounts active and confirmed |
| Verified TOTP factors, factor challenges | 2 each |
| Auth sessions, refresh tokens, unknown/unrevoked refresh tokens | 0 each |
| Family content, invitations, Storage objects, daily usage | 0 each |
| Review audits, adult eligibility, family seats | 0 each |
| Billing, purchase binding, feature enforcement, grace | All false |
| Staging project | ACTIVE_HEALTHY; preserved |
| GitHub secrets | No secret action performed; removal is still pending |

No Auth, profile, factor, token or secret deletion was authorized or performed.
No workflow, checkout, billing, production, deployment or release operation ran.
The account/profile foreign-key blocker represented by the two fixture
households has been removed without disabling any constraint or security control.

The [previous offline validation](A14-CLEANUP-PREPARED-2026-12-11.json) remains
**147 passed, zero failed or skipped**, including the approved COMMIT variant and
atomic rollback cases. That suite was not repeated for this execution-only
follow-up. Fresh hosted preconditions, the exact application variant diff and
independent post-commit counts were verified; account and secret cleanup are
not recorded as passes.

## Remaining owner action

Using [Staging V2 Auth Users](https://supabase.com/dashboard/project/axlfbhiedcrefyffmfvs/auth/users),
remove only:

- `solapath-qualification-v2-a14-applicant-dec11@example.invalid`
- `solapath-qualification-v2-a14-reviewer-dec11@example.invalid`

Using [repository Actions secrets](https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions),
remove only `SOLAPATH_STAGING_A14_CONFIG`. Keep the staging project and
`SOLAPATH_STAGING_AUTH_CONFIG`. Then independently verify absence of the two
accounts and associated identities, sessions, refresh tokens, MFA resources,
profiles and application fixtures, and confirm the exact secret is absent.

A-14 negative role/MFA boundaries and application-fixture cleanup are PASS.
Full A-14 operational closure remains pending Auth/secret cleanup. A-03 remains
blocked awaiting an expiration-specific Edge diagnostic under Supabase ticket
**SU-592932**; this cleanup does not resolve that provider evidence gap. Full
Stage A, Apple StoreKit and membership release gates remain open.
