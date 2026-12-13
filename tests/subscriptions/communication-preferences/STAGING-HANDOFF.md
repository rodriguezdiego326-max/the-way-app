# Communication preferences — staging preparation

Current status: **bounded staging RPC qualified**. See [HOSTED-QUALIFICATION.md](HOSTED-QUALIFICATION.md), the original hosted receipt and independent postcheck record. The following sections preserve the earlier preparation/offline milestone.

## Historical milestone record

December 13, 2026. **Prepared, not applied.** No schema, preference, Auth session, application or TestFlight change occurred during this milestone.

## Current verified baseline

The exact retained v7 verifier (SHA-256 d77fb655c7e4bec6b127a54453ddcd5ad3912bdc66ec42504b244311191cdaa7) was executed read-only against axlfbhiedcrefyffmfvs and returned a17_former_household_fixture_verified, 69 categories, 520 fields and 1,017 bounded added invitation rows. Separate metadata checks found three Auth accounts, zero sessions/refresh-token rows, no preference table and no candidate schema. Required Auth user/session column names and types exist. Existing private.staging_export_actor delegates to private.billing_require_active_actor; the preference candidate does not replace either function.

## Prepared packet

prepare.mjs accepts only the exact staging reference and exact retained baseline bytes. It prepares a provider-transaction body, with no nested BEGIN/COMMIT and no automatic tool call. install-manifest.json pins the generated body. The private assembled packet is reproducible from that source and the retained v7 verifier.

Before DDL, the packet locks Auth and all 56 cataloged staging tables in SHARE mode, reruns the retained verifier, then checks installer/project/purpose, absent table/schema/RPC, exactly three known synthetic accounts and zero sessions. A matching setting is a secondary guard, not independent proof of project identity; the connector/runner must also bind the destination externally.

The additive section creates only private.communication_preferences, preference_export_candidate with its projection, and public.export_my_communication_preferences_v1(). The public wrapper is invoker-security, exposes no subject argument, and is executable only by authenticated. It adds exactly four synthetic preference rows: A email=false, in_app=false, push=true; B email=true; C absent. All dates are 2026-12-01T12:00:00Z. IDs are resolved from existing exact synthetic emails, not copied from production. No Auth rows, release controls, old export functions, communication workers or consent-revocation triggers are created/changed.

Postconditions check four rows, no direct table grants for anon/authenticated/service_role, no noninternal preference triggers and no sessions. No production trigger is omitted from an existing table: this is a new isolated staging table without communication delivery infrastructure. This scope must remain explicit in any result.

## Verification and limits

Eight tests passed: five projection groups plus three preparation/installation groups. Focused ESLint passed. PGlite tests verify wrong/missing target settings, modified baseline rejection at preparation, late transaction rollback, exact A/B fixtures, RPC grants and collision rejection. The real retained baseline verifier passed separately on staging. The entire combined installation packet has not been applied or executed in a full local replica of v7; offline installer tests cover its additive section on a synthetic prerequisite schema. Do not report these as hosted authenticated checks.

## Next execution sequence

1. Implement a genuine-client runner using the existing three test-account credentials through the protected workflow. Bind exact repository, branch, reviewed commit, staging origin, packet digest and fresh preflight; exclude the main project. Do not print passwords, tokens or raw provider errors.
2. Run the actual projection, wrapper and expected A/B/C response through the offline transport harness before supplying credentials. The runner must allow only reviewed sign-in, get-user, local sign-out and this read-only RPC route.
3. Apply the packet only once in a provider transaction after fresh preflight. Independently verify table shape, constraints, grants, function body hashes, exact synthetic rows and unchanged prior functions/rows with the new objects explicitly excluded from the old catalog comparison.
4. Run genuine authenticated A/B/C exact exports, denied other-account arguments/private access, malformed/expired credential rejection, local sign-out and denial of the same revoked bearer. Verify zero leftover sessions and unchanged synthetic preferences.
5. Only after hosted qualification integrate the category into the full collector and qualify app/native delivery. Build 312 remains unchanged until a separately qualified candidate is ready.

No permission request is pending. Remaining work is implementation and verification of the runner and independent post-install verifier. No full A-17, new category, release or physical-device pass is claimed.

Update: runner.mjs and verify.mjs now implement the client core and independent post-install checks. RUNNER-VERIFIER.md records 13 passing offline groups and the read-only retained-state capture. Protected workflow entry-point integration is still required; the packet remains unapplied.
