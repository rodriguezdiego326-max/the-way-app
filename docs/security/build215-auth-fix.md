# Build 215 authentication compatibility fix and atomic migration test

First real Supabase test run 47604700812 installed the three components and passed real JWT/MFA denial, then failed owner resume with SQLSTATE 21000, DELETE requires a WHERE clause. The two preview-clearing statements now explicitly target non-null primary-key IDs. No safe-update extension, role, or security setting is disabled. The real Auth regression also creates both kinds of review before pause and verifies each is cleared without sending anything.

The assembler removes only the outer transaction wrappers of the three reviewed source files and combines them in fixed order. Disposable PostgreSQL CI uses psql single-transaction mode. The local Supabase workflow creates a migration filename via the installed CLI and runs migration up against the disposable local database. It must pass with all fingerprint checks intact. A production migration filename and tracked source file are not yet promoted; collect the generated migration only after validation. No production changes, signed build, or provider calls.

Release gates remain: successful updated real Auth and combined migration regression, live preflight/backup verification, retention/reconciliation scope review, approved deployment and native build verification.
