# Staging privileged RPC review — December 9, 2026

**Result: no concrete authorization blocker found in the nine advisor-flagged functions for this bounded staging database qualification.** The findings remain recorded. This source review does not certify real bearer/session behavior or the entire application's security.

## Evidence

The reviewed prerequisite is the exact artifact from contained CI run [48477523396](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48477523396), source `e1ff87b8bf0c098def50e047714aec10c2a4b87e`. Its SHA-256 is `7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a`. Independent review checked all 12 pinned source files and 109 selected statements against the manifest. The [hosted verification record](STAGING-BOOTSTRAP-VERIFICATION-2026-12-09.json) preserves the advisor findings and the exact match between the deployed migration history and qualified body.

The eight household RPCs and role lookup use SECURITY DEFINER intentionally to access protected membership/registry tables. All nine have a fixed empty search path, schema-qualified application references, explicit PUBLIC/anon EXECUTE revocation, an authenticated grant, and no dynamic SQL. Acting identity comes from `auth.uid()`, household authority from membership rows, and app-administrator authority from the private registry. None uses `user_metadata` as authority.

## Per-function assessment

| Function | Reviewed authorization boundary |
| --- | --- |
| `create_family_profile` | Requires a non-null caller identity, serializes creation for that actor, and creates the family and OWNER membership for that same actor. An existing OWNER gets their current family; an existing ADULT cannot create another. Elevated access enables writes that direct client grants prohibit. |
| `create_family_invitation` | Requires the caller's actual OWNER membership in the requested family. Accepts only supported expiry choices or no expiry and generates the code with 16 random bytes. The caller cannot choose the acting identity or code. |
| `preview_family_invitation` | Requires an authenticated identity and possession of the matching code. Returns bounded status, family name, expiry, and adult-count metadata without changing membership. This is a code-scoped preview, not a member-only read. |
| `accept_family_invitation` | Derives the joining actor from Auth identity; locks the invitation and household operation; rejects used, revoked, expired, unavailable, duplicate-membership, and full-household cases. Creates only an ADULT membership for that actor and consumes the invitation. |
| `revoke_family_invitation` | Locks the resolved invitation and requires current OWNER membership in that invitation's actual family. Refuses accepted invitations and changes only its revocation state. |
| `remove_family_adult` | Requires current OWNER membership in the named family. Restricts target lookup to that family, prohibits self-removal, and permits removal only of an ADULT membership. A target ID cannot become the acting identity. |
| `leave_family` | Locks only the caller's own membership in the requested family. Refuses nonmembers and OWNER departures; removes only the caller's ADULT membership. |
| `get_family_account_summaries` | Requires current household membership through the private helper. Elevated reads return a limited co-member summary despite profiles having own-user RLS. Outsiders receive no rows. |
| `get_app_admin_role` | Looks up only the caller's active entry in the inaccessible private administrator registry. Caller-supplied role/profile/user metadata cannot assign that role. Returning a role does not authorize an owner operation; the separate owner guard also requires AAL2. |

## Remaining runtime distinctions

These nine foundation functions do not independently validate `auth.sessions`, bans, or token revocation. Real HTTP sign-in, bearer validation, session expiry/revocation, logout, and MFA remain unqualified. The successfully rolled-back SQL role/claim fixtures establish only their tested database behavior.

A matching used, revoked, or expired invitation code can still return the bounded preview metadata. Do not describe revocation as hiding all preview information. Accepting a code establishes household ADULT membership only; it does not establish independent adult eligibility or allocate a paid subscription seat.

The review did not alter SQL, grants, policies, hosted configuration, or function behavior. Performance findings and the explicit legacy CI hold remain separate work in the [qualification report](STAGING-BOOTSTRAP-QUALIFICATION-2026-12-09.md).
