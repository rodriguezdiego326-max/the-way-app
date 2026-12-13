# Preference runner and independent verifier

Current status: **bounded staging RPC qualified**. See [HOSTED-QUALIFICATION.md](HOSTED-QUALIFICATION.md), the original hosted receipt and independent postcheck record. The following sections preserve the earlier preparation/offline milestone.

## Historical milestone record

December 13, 2026. Implemented and tested offline; not connected to a live workflow. No installation, hosted sign-in or new build occurred.

runner.mjs provides a callable qualification core and a constrained transport. It requires exact staging identity, branch, matching reviewed source, matching prepared packet hash, fresh installation verification (15 minutes), zero initial sessions and three distinct synthetic account bindings. It permits password sign-in, Auth identity lookup, local sign-out and only the preference RPC. It blocks admin, refresh-token and general table routes before networking. RPC responses are capped at 16 KiB, reject redirects and have a 20-second timeout; inherited Auth transport has its existing request/deadline limits.

The 16 client checks cover anonymous RPC denial, then each A/B/C account's issued/accepted identity, exact projected export, rejected other-account argument, local sign-out and rejection of the same revoked bearer. All output is reduced to named pass/fail cases. Failed export checks do not skip sign-out. Cleanup failure prevents a pass; independent post-run verification remains mandatory. Tokens/passwords/provider error bodies are not included in receipts.

This core does **not** independently authenticate its configuration or establish GitHub workflow identity. Its live entry point must enforce clean checkout, exact repository/branch/commit/workflow/run attempt, protected credentials, independently verified installation and fresh preflight before calling it. There is no CLI auto-execution, new workflow job or credential retrieval in this milestone. hostedAuthEstablished stays false; synthetic tests cannot label themselves genuine hosted qualification.

verify.mjs builds an independent read-only SQL verifier. retained-state.json is a pre-install read-only staging capture of hashes/counts for all 56 fixed tables, 51 retained public/private functions and their catalog metadata. It contains no row content or credentials. Verification excludes only the explicitly added wrapper/candidate schema from the prior-function comparison, then checks the new function bodies/configuration, table columns/key/channel constraint/Auth cascade, RLS/no-policy state, grants, exact four synthetic rows and zero Auth sessions/refresh rows. Added function overloads are rejected. Any snapshot must be refreshed or reconfirmed immediately before an eventual installation.

The verifier is not a complete database integrity inventory: Auth/provider-managed internals, every index/default/schema privilege and unrelated new relations are outside this retained-state comparison. The full retained v7 preflight remains required before installation. Actual installed grants, exposure, helper-role authority and provider behavior still require hosted confirmation. New packet/provider ledger atomicity is required; no partial installation is accepted.

Validation: **13 offline test groups pass** (five projection, four installer/verifier, four transport/runner groups). The success-path transport scenario contains 16 synthetic checks; this number is not added to the test-group count. Tests deliberately change fixture values, grants, function security, table shape and retained rows; each is rejected and rolled back. Tests also block wrong/stale/unverified configuration with zero requests, force bad output and accepted revoked tokens, and verify cleanup plus redacted receipts. Focused ESLint passes.

PGlite records NOT NULL constraints separately from the hosted PostgreSQL version. The verifier checks required columns directly and counts the other three constraints independently, preserving the same required schema across versions.

Next: integrate a protected manual CI job with source/installation identity validation and the existing synthetic credentials; rehearse that wrapper offline. Then refresh the v7 and retained-state preflights, apply the reviewed staging packet once, run the independent verifier, and perform genuine authenticated qualification. Build 312 and all hosted/delivery coverage statuses remain unchanged.
