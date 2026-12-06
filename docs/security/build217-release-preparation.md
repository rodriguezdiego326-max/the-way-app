# Build 217 release preparation

Integrated source 1911f2db7133e598172cb46e04708f456e15f9ff: real local Auth workflow 47614872139 passed; isolated PostgreSQL candidate job in 47614872290 passed; app-validation failed TypeScript TS2345 because the metric card renderer accepted only a string-indexed band record but operations additionally carries boolean/numeric flags. Fix narrows the renderer to the exact keys in the label map and corresponding band values. No SQL or privacy semantics changed.

This commit assembles the two validated analytics SQL candidates into one atomic transaction, tests deliberate rollback restoring Build 216, uses a generated local migration identity and checks the ledger in real local Auth, and retains the exact successful artifact. No production mutation or native version bump. Prior Build 216 migration remains intact.

Gates: both exact-package workflows pass; verify artifact identity; read-only live schema/permissions/metadata compatibility and prior backup availability; ensure production pause and consent remain unchanged. Deploy only the validated SQL after passing gates; verify ACLs, live owner-session checks, existing safeguards, ledger, advisor changes and no unexpected writes. Synchronize the actual production migration to GitHub, update Xcode and Codemagic together, revalidate before TestFlight. Keep main at verified Build 216 until device pass. No public release or new tracking.

Metrics: existing aggregate account metadata only; engagement/community and transactional counts use fixed ranges, not formal differential privacy. Test/admin accounts included, recent sign-in not active app use, no uptime or provider delivery guarantee.
