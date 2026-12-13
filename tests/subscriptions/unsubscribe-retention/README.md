# Approved unsubscribe-test period: isolated implementation

December 13, 2026. The owner replied “Continue” directly to the 90-day policy approval request. This approves the narrow period, not production activation or the other retention scopes. Current Git branch: codex/a17-unsubscribe-retention.

Candidate due time is the later of expiry/use plus 2,160 hours (90 UTC days). Invalid/infinite dates fail closed. Dry-run plans are private in-memory row snapshots; they contain internal identifiers/token hashes and must never be exported or logged. No such plan or hosted row was read or published. The executor has no API grants, runs with caller privileges, defaults disabled, requires a separate restore-readiness gate, and caps work at 100 rows. Full row identity and age are rechecked under a row lock. Table locks serialize hold/token additions; even an overdue hold remains blocking until explicitly released. Token overlap with branded-email attempts blocks disposal to preserve route behavior. Any batch error rolls back that transaction.

Read-only main-project function metadata was observed at 2026-12-13T19:08:19Z. The exact two hosted handler definitions and their hashes/permissions are retained. Public test-unsubscribe is executable only by postgres/service_role; branded fallback only by postgres. No grants were changed. The synthetic adapter stubs hashing and eligibility and models only fields needed by these bodies; it does not qualify real cryptography, eligibility, RLS, Auth or the full hosted schema.

Nine PGlite test groups passed: UTC boundary, disabled/restore gate, consent and enrollment preservation, holds, stale row renewal/replacement/deletion, cross-route overlap, 205-row batches and private roles, transaction failure rollback, and actual handler control flow before/after test-record disposal. The PostgreSQL CI harness separately exercises three simultaneous-writer cases plus transaction rollback and a logical restore rehearsal. Those results must be recorded after the run, not inferred from local tests.

This is an offline prototype, not a migration or scheduler. Restore-readiness is a deliberately false integration gate; toggling it in a synthetic test is not provider recovery proof. Logical replay demonstrates reapplying age policy before access, not physical backup restoration or newer hold-state recovery. Remaining: real schema/trigger/dependency review, authenticated private operator adapter, statement/lock timeout and throughput review, authoritative current holds after restore, hosted recovery rehearsal, sanitized dry-run review and explicit production activation. No real records were deleted; staging export fixtures, Build 312, v9 collector and production remain unchanged.

## Isolated PostgreSQL result

Run 1 (49151665534), source 673defe8a6335f51ae44a2ceebdce7829742be91: all nine PGlite groups and all five PostgreSQL checks passed. Three writers overlapped cleanup: expiry renewal, hold insertion and branded-token insertion; cleanup waited and preserved the row. Transaction rollback and logical restore/reapply checks also passed. Original sanitized receipt is retained unchanged. Artifact 16692106145 archive SHA-256 ff99bb1493d336f005b5d2577211684cef07d00bfe23e35678dd97a5744ed0d1 was independently verified after download. No hosted Supabase rows were accessed by this workflow.

## Deadline and isolation hardening

The caller must establish positive statement/idle transaction timeouts <=30 seconds and lock timeout <=5 seconds before starting a statement. Planning and applying both reject missing/unbounded settings. Only READ COMMITTED is accepted: a stale repeatable-read snapshot could miss a concurrently committed hold even after waiting for its table lock. Ten PGlite groups now pass, including rejected timeout settings/isolation modes. Separate PostgreSQL timeout rollback cases are added and pending CI.

Metadata-only main-project review at 2026-12-13T19:31:50Z confirmed the six-column target, private RLS, postgres-only grants, no incoming foreign keys and no custom triggers. Enrollment also has no custom triggers. Branded attempts has 15 columns, a draft parent, and two INSERT/UPDATE triggers (audit and owner-test guard); the minimal fixture does not reproduce that graph. No row data was queried. Full hosted adapter, those fallback trigger dependencies and current hold/restore integration remain open.

## Bounded execution and fallback trigger evidence

Run 2 (49153847867), source 2a70ac802185bbd6a375ee7684883fe4eb2043be: all ten PGlite groups and seven PostgreSQL checks passed, including lock-timeout and statement-timeout rollback. Original receipt: isolated-bounds-receipt.json. Artifact 16692872761 archive SHA-256 1ec6003f0b58d34b6778250822a047fa282bb89231f504e6891dc43631f4024b independently verified.

An eleventh local test passed using the exact hosted audit/owner-guard bodies attached to synthetic branded attempts. Existing-attempt unsubscribe changes consent and unsubscribed_at while preserving status; both triggers take their same-status return path. This qualifies that specific fallback update, not initial reservation, draft/audit dependencies, authentication or the entire hosted trigger graph. The expanded CI suite will provide its own result. Production remains disabled; hosted recovery, authoritative hold recovery and a private operator adapter remain open.

Expanded Run 3 (49154229557), source 5eb457a5155f0bf6f69f4cca79f605eb10027d8f: all eleven PGlite groups and seven PostgreSQL checks passed. Original receipt: isolated-trigger-receipt.json. Artifact 16692948046 archive sha256:ddcad75f4f8f7b32da75f56786b53e0a7e35da0889cda7b0ed450e7aeb1ed15e independently verified. This supersedes the pending expanded-suite note above; hosted integration limitations remain.

## Count-only private operator candidate

preview_batch returns only an eligible count capped at 100. run_batch builds and applies a private plan inside one database call, returns only the removed count, and retains the existing deadlines, isolation, activation/restore gates and transactional rollback. No app/service role receives access. The lower-level functions remain private implementation surfaces, not an external operator API. A hosted least-privilege identity and authenticated connection are still unimplemented; this is not an operational deployment.

Synthetic recovery coverage replays old test rows while preserving a newer unreleased hold. The operator refuses execution while restore_ready is false, then preserves the held row even after its review date. This proves behavior when current holds are supplied; it does not prove the authority, availability or completeness of a provider's recovered hold state. Before hosted recovery, reset both gates outside the restored snapshot, reconcile authoritative current holds, verify consent/enrollment and review a count-only dry run before considering activation. No automatic restoration or gate opening is implemented.

Run 4 (49155171550), source 506d92d8fb56823da27b37ed5dc7ff000fd74403: all fourteen PGlite groups and eight PostgreSQL checks passed. Original receipt: isolated-operator-receipt.json. Artifact 16693736073 archive sha256:b953b2d0bbe26b9c477f00f95e320cc3ccf5b79959035884e3d01a25fb97c209 independently verified. Hosted operator connection and provider recovery remain unverified.

## Isolated execute-only access adapter

operator.sql creates a NOLOGIN, non-superuser, non-BYPASSRLS test operator with access only to two fixed-search-path, schema-qualified, count-only functions. It receives no private table access, implementation function access, gate/hold mutation privilege or schema creation privilege. No credentials, login membership, hosted grants or Data API surface are provisioned. The definer is the disposable installer's table owner; narrowing and reviewing a hosted execution owner remains required before deployment.

Access tests exercise read/mutation denial, disabled execution, bounded deadline enforcement and caller search-path poisoning. The PostgreSQL harness uses SET SESSION AUTHORIZATION for a distinct session identity when checking SET ROLE postgres denial; SET ROLE alone from an originally privileged session is not evidence of that boundary. Synthetic access is not an authenticated hosted connection or provider recovery qualification.

## Recovery quarantine rehearsal

recovery-quarantine.sql is an administrator-only offline script that resets restored activation/restore-readiness controls to exactly one false/false row in a bounded transaction. It preserves target rows, current holds and consent. Tests cover enabled, missing and duplicated restored control rows. Operator access must be blocked before restoring and remain blocked until this reset succeeds; the script alone does not isolate a running app, establish an external recovery authority or stop a cleanup transaction that already committed. No automatic release of quarantine is included. Hosted restore orchestration and its access barrier remain unimplemented.

Run 5 (49155799277), source 6ccfd252d4802a32e7f0364a15a3cf1f544cece3: all sixteen PGlite groups and nine PostgreSQL checks passed, including separate-session role escalation denial. Original receipt: isolated-access-receipt.json. Artifact 16693353625 archive sha256:99d9b1389d13c676600f08d75ecf76319dfb00990ec2e32943548208bd8bc1da independently verified.

Run 6 (49155918670), source d7b85af259e0270628c1605fd3fe01b8519e138e: all seventeen PGlite groups and ten PostgreSQL checks passed. Original receipt: isolated-quarantine-receipt.json. Artifact 16693124894 archive sha256:19471a2952ee5eaecc328a3043e2b130d15c818a771f3083b89b6b14bd89afc3 independently verified. Hosted restore/access isolation remains unverified.

## Dedicated isolated execution owner

The two entry points now belong to a separate NOLOGIN, non-superuser, non-BYPASSRLS retention_executor instead of the installer. It has no consent/enrollment access. Table locks require UPDATE privileges on controls, holds and branded attempts; SELECT-only RLS policies prevent row changes there. Target-row FOR UPDATE requires UPDATE privilege and a visible UPDATE policy; WITH CHECK(false) rejects replacement rows while allowing locking. Target SELECT/DELETE are granted for the executor's narrow purpose. Only the two count-only wrappers are granted to retention_operator, with no executor membership or private schema access. The executor itself is a trusted non-login deletion identity; it must never be granted to an application/login role. These isolated policies must be reviewed against all existing hosted permissive policies before any deployment; PostgreSQL combines permissive policies with OR.

## Hosted integration preflight: blocked by staging dependency gap

Metadata-only review of staging axlfbhiedcrefyffmfvs found the six-column unsubscribe-test table with RLS enabled, but no branded-attempt table. The exact reviewed draft/control/audit/guard relations and owner-session/hash/eligibility/unsubscribe/audit/guard functions were also absent. No candidate schemas or role names collided. See staging-dependency-metadata.json for the exact scope; this is not an inventory of all staging objects. Production pg_policies had no policies for the two reviewed private tables at observation time.

The original branded-attempt table is defined in 20261205211755_communication_branded_owner_email_pilot.sql and depends on communication_drafts; its later audit/guard graph is in 20261206042120_communication_build215_security.sql. Those files also introduce broader email/admin behavior. Do not run them wholesale just to satisfy a retention dependency, invent an empty branded table as hosted qualification, or remove the overlap check. Next hosted prerequisite is a separately reviewed communications schema-parity plan with delivery disabled and rollback scoped to new objects. The retention prototype is not deployable to the currently observed staging schema. No hosted change was attempted.

Run 7 (49156287893), source 3740c4ae771eceb4ac130ed464bb30f8f72dd0ac: all eighteen PGlite groups and eleven PostgreSQL checks passed. Original receipt: isolated-owner-receipt.json. Artifact 16694226220 archive sha256:27f6b0b08247c51cbcf4ca4943e9a1017e49d83de1c451d5b9be53bee3d05cf4 independently verified. This qualifies the isolated execution role, not hosted schema parity or provider recovery.

## Communications dependency adapter qualification

The new dependency-adapter.sql is OFFLINE ONLY. It extracts full draft, branded-attempt, audit and guard table definitions plus address hashing, eligibility and consent-revocation functions from tracked migrations. dependency-adapter-provenance.json records exact source paths and hashes. Existing captured hosted audit/guard and unsubscribe bodies are exercised with those dependencies. Auth/profile scaffolding is synthetic; this is not a hosted migration, a full Auth implementation or a claim that all current hosted definitions match the repository.

Three local groups passed: reserved/attempting/accepted lifecycle with real SHA-256 then unsubscribe after test cleanup (including enrollment revocation); changed-email and banned-account rejection; duplicate reservation with audit rollback. These remove the earlier identity-hash/always-eligible stubs for this dedicated suite. Existing lightweight tests remain separate. No send RPC, email queue, credentials, scheduling or network operation is added. Staging schema parity remains an integration prerequisite.

Run 8 (49157844246), source 22dbaf0c6ae411f1ae64d45f7ecf3b1770e2c1ff: all twenty-one PGlite groups and eleven PostgreSQL checks passed. Original receipt: isolated-dependency-receipt.json. Artifact 16694043089 archive sha256:df4bd3b4015547f9000bce8be60952ad86afa419520ad211a08601c9255db354 independently verified. Metadata-only comparison confirms exact body matches for the three newly extracted helper functions against production; staging has no custom triggers on the reviewed auth.users and communication_preferences tables. See dependency-hosted-review.json. Scoped design: staging-integration-plan.md. No hosted migration is prepared or approved yet.
