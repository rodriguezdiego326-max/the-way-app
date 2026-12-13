# A-17 community export v6 candidate

Status: **hosted, native and bounded Build 310 phone qualification complete.** [Run 114](HOSTED-QUALIFICATION.md) passed all 26 genuine-client checks. The [app integration handoff](../../A17-V6-APP-INTEGRATION.md) and [Build 310 device evidence](../../A17-V6-BUILD310-DEVICE-QUALIFICATION.md) record the qualified v6 baseline. The separate [v7 former-household export](../former-household/HOSTED-QUALIFICATION.md) is now installed and hosted-qualified; [v7 staging integration and native simulator qualification](../../A17-V7-NATIVE-QUALIFICATION.md) are also complete. V7 signing and phone qualification remain pending.

This opt-in candidate adds six categories and 29 allowed fields to the unchanged v5 collector: **68 categories / 517 fields** in total. Build 308 remains qualified for its existing 62-category / 488-field export. The candidate does not establish full account coverage or approve retention periods.

## Subject and field contract

| Source relation | Candidate category | Allowed fields |
| --- | --- | --- |
| private.app_admins | community_app_roles | role, active, created_at, updated_at |
| public.church_profiles | community_church_profiles | name, city, website, created_at, source |
| public.circles | community_circles | name, circle_type, description, privacy, created_at, updated_at |
| public.family_account_memberships | community_family_memberships | family_reference, role, joined_at |
| public.family_invitations | community_family_invitations | participant_role, expires_at, accepted_at, revoked_at, created_at |
| public.sermons | community_sermons | date, speaker, title, passage, series, created_at |

The independent [projection contract](projection-contract.json) is checked against both SQL field selection and the actual TypeScript collector. The role projection includes only the requester's own active or inactive role; it grants no administrator authority. Church, circle and sermon records must have the requester as their stored owner/author. Released or unowned church records are excluded. Ministry text can contain information about others; the projection does not claim that allowed text is anonymous or free of third-party content.

Family membership must belong to the requester and a currently authorized household, with a consistent OWNER/ADULT relationship. Invitation history additionally requires the requester to be its issuer or acceptor. The response derives `issuer`, `acceptor` or `both`; it does not expose invitation codes or the other participant's identity. **Former-household invitation history remains excluded by v6.** Its separate [v7 field decision and implementation](../former-household/README.md) permit only the requester's own action role and timestamps; hosted qualification passes, with native/device qualification pending. The current household UUID is already present in the existing `family_profiles` export; `family_reference` uses that same personal identifier, not an anonymous label.

Membership row IDs and roles travel only in the RPC validation envelope and are discarded before file serialization. The final file excludes internal membership IDs, peer profile IDs, raw administrator rows, invite codes, operational church IDs, credentials, configuration, tokens and sessions.

## Authorization and complete-file checks

The zero-argument public SQL function is `SECURITY INVOKER`; its implementation is a private `SECURITY DEFINER` function with an empty search path. Both explicitly grant execution only to `authenticated`. Existing private-schema access and active-session checks are prerequisites; no raw table access or schema privilege is added. The actor comes from the existing staging session helper and must match `auth.uid()`. Missing, revoked, expired or mismatched sessions, banned accounts and deleted accounts fail.

The wrapper verifies the account, reads the requester's membership, checks it against the community response, collects the unchanged v5 response, compares its sanitized household identifier, re-reads membership, and verifies the account again. An Auth listener covers the entire operation, including a switch away and back. Membership removal, replacement or role changes across those checks invalidate the file. Existing v5 verifies household owner/role consistency before excluding the owner's profile ID from its file; v6 preserves that exclusion.

Strict keys, exact counts, scalar types, valid timestamps and allowed roles reject malformed responses. Row and UTF-8 byte limits apply to the community response and the combined export. The total row budget includes all four membership reads. Limits are 50,000 rows and 25 MiB; failure rejects the complete file instead of returning a partial export. Fixed errors omit provider diagnostics. Multiple requests are sequential snapshots, not an atomic account-wide snapshot; the candidate does not promise to observe an intermediate household change that is fully reverted between reads.

## Guarded installation packet

[`assemble-staging-community-export.mjs`](../../../../scripts/assemble-staging-community-export.mjs) generates SQL without connecting to or changing a provider. Its baseline is the retained December 12 v5 metadata observation, not a fresh hosted observation. The generator pins both the catalog and query digests and checks all 73 relation definitions/privileges plus the six existing authority/export functions before and after the candidate change.

The packet requires the exact V2 staging project and purpose, postgres installer, the three existing synthetic accounts, zero sessions/refresh rows/MFA factors, all billing controls off, no administrators or cron, no public-schema creation rights, and no overload/collision for either new function. It locks the reviewed tables during installation and checks the exact new function bodies, ownership, signatures, search paths and execution grants. It creates two functions and changes only their execution permissions. It does not seed users, roles, fixtures or app records. A fresh hosted preflight is still required before applying it.

The disposable PGlite fixture applies the packet to the reproduced baseline, then adds synthetic records and Auth shims. Its existing provider-default privilege emulation is fixture-only. It is not evidence of genuine Supabase Auth, PostgREST behavior or the production schema.

## Validation

**172/172 targeted tests pass:** 34 new PostgreSQL tests, 45 new collector tests, 61 unchanged billing tests and 32 retained v5 review tests. TypeScript type checking, changed-file ESLint and whitespace checks pass. The actual collector and actual SQL are exercised together for all three synthetic actors. Checks include field isolation, current-household participation, revoked authority, account switches, failure cleanup, over-1,000-row completeness, row/byte limits, malformed responses and guarded-installer drift. The retained review still rejects a full-A17 completion claim.

Run the tests from the repository root:

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/community-export.test.mjs tests/subscriptions/data-export-community.test.mjs
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/billing-export.test.mjs tests/subscriptions/data-export-billing.test.mjs scripts/test-a17-v5-review.mjs
npm run typecheck
npx eslint src/lib/dataExportCommunity.ts scripts/assemble-staging-community-export.mjs tests/subscriptions/staging-export/community/*.mjs tests/subscriptions/community-export.test.mjs tests/subscriptions/data-export-community.test.mjs
git diff --check
```

The [offline evidence](../../evidence/A17-COMMUNITY-V6-OFFLINE-2026-12-12.json) records runtime, source hashes, packet identity and results. The JavaScript network guard blocks application networking during those tests; it is not an operating-system network sandbox.

## Remaining scope

Six of the 75 reviewed subject-response candidates have hosted-qualified implementations; the other 69 are not implemented by this change. Native and the bounded Build 310 phone sequence are now qualified separately; the limited invitation history is not complete historical coverage. Four reference-contributor resolutions, six store/provider scopes and all 15 retention decisions remain open. The immutable v5 ledger and signed Build 308 receipts remain historical evidence of their own source and scope.

The hosted fixture, independently expected outputs and genuine-client checks are complete in Run 114. Native verification, signed Build 310, owner-only TestFlight delivery and the [bounded phone qualification](../../A17-V6-BUILD310-DEVICE-QUALIFICATION.md) are now complete. Restricted former-household v7 subsequently passed Run 115's 29 hosted checks and independent verification with zero sessions; it preserves all original v6 fixtures and outputs. Its next gate is staging app/native integration. The [retention/deletion map](RETENTION-DELETION-MAP.md) records unresolved lifecycle work. This evidence closure changes no production service, retention job or app binary.
