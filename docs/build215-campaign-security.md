# Build 215 — campaign security candidate (partial; not release ready)

Baseline: tested Build 214, commit 20c4ec41b3d5543b97a08f889e19d0645f0e7005. Main was still Build 212 when inspected. Keep production email and push locked; do not change mailing-address or consent requirements.

## Included
Bilingual client-only channel, status and inclusive UTC date filters on the existing App Owner campaign-plan history (latest 50). Filtered data never changes plan eligibility or authorization. Duplicate-plan detection still uses unfiltered history. No database schema, send endpoint or delivery permission changed. No version bump until remaining security work is verified.

## Existing controls observed in source
- Plan uniqueness on (draft_id, revision), live owner session checks, expiring preview and audience fingerprint.
- In-app publication has an existing pause/arm mechanism; publication receipts are unique by publication and recipient.
- Push reviews and no-send rehearsals have private records. Do not conflate rehearsal with actual delivery.

## Remaining implementation and release gates
- Add append-only, owner/MFA-authorized, server-generated event history for draft create/edit/archive, prepare/cancel, reviews, rehearsals, approval, publication and attempted/actual delivery outcomes. Record actor, channel, draft/revision, event type, server time and safe outcome only; no addresses, tokens, recipient identifiers or body content. Distinguish historical backfill from newly captured events. Explicitly limit/paginate read access and enforce privileges/RLS. Failed transactions need a separate durable logging boundary; do not claim a rolled-back insert logs a failed action.
- Add administrator filter only after actor metadata and access scope are implemented on the server. Current endpoint is owner scoped and does not return actor metadata.
- Integrate an owner-only campaign emergency pause with existing in-app arming and owner-test controls, serialized with execution gates. Resume must require fresh confirmation/review, not unlock production email or push. Do not pause unrelated transactional welcome, reminder or security messages. Verify concurrency and document already-in-flight provider limitations.
- Preserve existing uniqueness constraints; add durable idempotency claims before any future production provider attempt and reconcile ambiguous outcomes without automatic retry. No external send implementation in this phase.
- Run lint, typecheck, production build, iOS sync, SQL migration checks in staging, authorization/MFA and concurrency regression, then update build numbers consistently and verify device. Do not merge or deploy until passing.

## Device acceptance for filters
1. Open history with mixed channel/status records; default shows all returned plans.
2. Filter channel, status, inclusive UTC date ranges, and combinations. Check empty results and invalid ranges.
3. Clear filters; all records return. Hidden plans still prevent duplicate preparation.
4. Switch language; all labels and messages localize. Existing cancel confirmation still required and filter changes clear it.
5. Confirm no real send, no changed consent, and no change to locked production channels.
