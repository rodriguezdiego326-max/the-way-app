# Build 215 authentication compatibility fix and atomic migration test

First real Supabase test run 47604700812 installed the three components and passed real JWT/MFA denial, then failed owner resume with SQLSTATE 21000, DELETE requires a WHERE clause. The two preview-clearing statements now explicitly target non-null primary-key IDs. No safe-update extension, role, or security setting is disabled. The real Auth regression also creates both kinds of review before pause and verifies each is cleared without sending anything.

The assembler removes only the outer transaction wrappers of the three reviewed source files and combines them in fixed order. Disposable PostgreSQL CI uses psql single-transaction mode. The local Supabase workflow creates a migration filename via the installed CLI and runs migration up against the disposable local database. It must pass with all fingerprint checks intact. A production migration filename and tracked source file are not yet promoted; collect the generated migration only after validation. No production changes, signed build, or provider calls.

Release gates remain: successful updated real Auth and combined migration regression, live preflight/backup verification, retention/reconciliation scope review, approved deployment and native build verification.

## Supabase CLI transaction correction

Run 47606484167 passed the combined PostgreSQL and application checks. Run 47606484126 failed before real Auth tests at LOCK TABLE (SQLSTATE 25P01): the CLI did not supply the assumed explicit transaction. The assembler now emits one explicit BEGIN/COMMIT around all three bodies. PostgreSQL regression deliberately fails just before the final COMMIT to verify schema rollback, then applies the same unmodified package. The local Supabase CLI workflow verifies its migration ledger row and retains the generated migration artifact only after the complete job succeeds. The ledger and schema are checked independently; do not assume the CLI's ledger write shares the schema transaction. This remains a staging candidate, not a production deployment.
