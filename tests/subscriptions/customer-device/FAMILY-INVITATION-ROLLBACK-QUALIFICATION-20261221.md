# Staging Family invitation owner-only authorization — 2026-12-21
Project: existing SOLAPATH Staging V2 only. Release remains disabled.
The existing family_invitations owner SELECT policy is PERMISSIVE and
qualification_active_family_session_v1 is RESTRICTIVE. They combine with AND
for authenticated access. The active-session staging overlay does not grant
independent invitation visibility. Authenticated has SELECT but no INSERT,
UPDATE or DELETE; RLS on family_profiles, family_account_memberships and
family_invitations enabled. No policy or grants changed.

Actual SQL rollback rehearsal passed 13/13: owner A own and foreign, adult B own
and foreign, owner C own and foreign, wrong session, missing session, expired
session, direct authenticated insert/update/delete and anonymous read. Two
synthetic families, three synthetic users and sessions, two synthetic pending
invitations. Synthetic UUID predicates restrict the SELECT to fixture rows. No
real signed Auth session, network, invite delivery, checkout, metering, paid
seat, or real customer records used. No invitation code printed or retained.

Independent postflight 2026-12-21 16:51:27.722799 UTC: 4 original Auth and 4
profiles, both exact original sorted UUID SHA-256 fingerprints
aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258;
zero marked fixture accounts, zero synthetic households; release false;
authenticated SELECT true and write false. No persistent mutation or spend.
The existing Build 365 native fence denied the invitation list endpoint, so
these proven DB read restrictions do not establish app/device list success.
Next: real signed short-lived fixtures using an exact-scoped customer route,
including owner list and adult/foreign denial, and separate paid-seat/invite
RPC business rules on intended host. No reopening expired test scopes.
