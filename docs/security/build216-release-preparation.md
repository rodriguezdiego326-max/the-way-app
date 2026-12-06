# Build 216 release preparation

Validated source baseline ba4f3612a0e05b1d314d1acd8a4cf67c6ae299f3: integrated PostgreSQL/concurrency/application run 47611601079 and real local Supabase authentication run 47611601073 both passed. These tested the two candidates individually in a disposable database. This commit packages them together into one explicit SQL transaction and requires the actual combined migration to pass rollback, ledger and authentication verification before promotion. The prior Build 215 migration is untouched.

Production read-only preflight: current audit RPC fingerprint d5d7795cc8a886e2512a22f22ff8a7d3 matches; global pause true; one App Owner explicitly opted out of push; four audit events; zero unresolved guards; new reporting RPC, reconciliation queue, table and name helper not deployed. Existing security advisor warning group: 112 authenticated SECURITY DEFINER functions, not a clean advisor report. New owner RPCs are subject to live MFA and negative tests. No production writes in this phase.

## Deployment gates
- Verify both latest workflows and retain exact generated Build 216 SQL from the successful artifact. Recheck current production schema, migration ledger, backup availability and global pause. Earlier completed backup evidence exists, but no restore test. No destructive operation needed.
- Apply exact validated combined migration through tracked migration tooling only after gates pass. Recheck all new RPC and helper ACLs, RLS and immutable ledger, existing 15 delivery gates, preserved audit records, unresolved guards, and consent. Do not automatically resume or send. Run security advisors and document new findings.
- Synchronize actual production migration version to GitHub without changing Build 215 migration, rerun CI against the exact tracked file, and update Xcode/Codemagic build number to 216 together. Do not force-push or publish to stores. Codemagic signed build and physical-device testing are separate gates.
- If a migration fails, verify rollback and ledger state before any retry. If post-deploy failure occurs, keep global pause and original guards, retain all audit/reconciliation rows and use a reviewed forward fix rather than restoring an older backup.

Scope: proposed 365-day review threshold, no purge; owner evidence classifications do not establish provider delivery or unlock unknown outcomes. Current profile labels are not historical identities. Existing production email/push locks remain in force. Build number remains 215 during preparation.
