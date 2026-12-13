# Disabled staging integration: scoped design

Target: SOLAPATH Staging `axlfbhiedcrefyffmfvs` only. This document is a design, not an approved migration. Production `tmdozaxdvammarxsxjai` remains metadata-only.

## Confirmed prerequisites

Metadata confirms compatible fields for auth.users, profiles, communication_preferences, communication_email_enrollments and communication_email_unsubscribe_tests. The draft, branded-attempt, audit and owner-guard tables and the reviewed communications helper/handler functions are missing. Existing candidate schemas and operator/executor roles were absent at the earlier preflight.

## Proposed scope

1. Add the four private tables from the dependency adapter, retaining real constraints, RLS and revoked app/service-role table access. Do not add draft management, send/reservation RPCs, queue workers or schedulers.
2. Add reviewed hash/eligibility, unsubscribe, audit/guard and preference-revocation functions. Default PUBLIC function execution must be revoked in the same transaction. The public unsubscribe handler may receive only its reviewed service-role grant; private helpers stay private.
3. Attach audit/guard triggers to the new branded-attempt table. The preference-revocation trigger is a distinct behavior change on an existing table: it revokes an enrollment when consent is removed. It requires an explicit scope review, existing-trigger collision check and synthetic regression qualification before deployment.
4. Add the disabled retention candidate, operator wrappers and restricted execution role. No login credentials, role membership, automatic activation or timer. Both controls begin false. Candidate role policies must be rechecked against current hosted policies at deployment time.

## Preparation still required before a deployment approval

- Completed for the three newly extracted hash/eligibility/preference-revocation bodies: exact matches against production, with matching security-definer/search-path settings. Other captured handlers retain their earlier metadata provenance.
- Staging metadata confirms no custom triggers on the reviewed preference/auth tables. Function grants and complete migration preconditions still require review.
- Build a single guarded, atomic staging migration with exact object/type preconditions and no IF NOT EXISTS masking drift. Do not run broad historical migrations.
- Rehearse installation and rollback on the expanded disposable adapter, including permission denial and full consent/enrollment behavior.
- Prepare rollback limited to newly created objects. Do not use broad schema CASCADE, remove existing staging tables, restore consent automatically, or silently drop populated new tables. If new tables acquire data, preserve evidence and require a reviewed rollback instead.
- Define the exact existing synthetic identities and cleanup checks for hosted execution without requesting or publishing secrets.

The isolated adapter currently qualifies full table constraints, hashing, eligibility, reservation/audit/guard transitions and preference-trigger revocation. It does not qualify real Supabase Auth, provider restore, an authenticated operator connection, or a hosted recovery access barrier. No migration has been applied.
