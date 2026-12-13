# Installed email-history staging candidate

December 13, 2026. Migration `a17_email_history_candidate_v1` was applied only to staging `axlfbhiedcrefyffmfvs` from reviewed source `57551eb2744d4bfc1befebc4382ccbb45c872b8a`.

Fresh preflight at 13:27:38 UTC verified the qualified v8 baseline. The provider transaction locks Auth and all 57 retained public/private tables, revalidates that baseline before DDL, and adds two private RLS tables, one private no-argument export function, one public invoker wrapper and four deterministic synthetic rows. The install packet SHA-256 is `6bb40121c0dd5ac0a99096f39ce6e8a7748a0ed7c6178160205d5586a672dd80`.

Independent read-only postcheck at 13:28:15 UTC returned `email_history_install_independently_verified`: all 56 original retained-table rows/catalogs and 51 existing public/private function identities were preserved, the separately checked preference fixture/function remained intact, new rows/constraints/function bodies/grants matched, and Auth sessions/refresh tokens were zero. Total public/private base tables: 59. No Auth writes or dispatch installation.

16 offline test groups pass, covering projection, installation/rollback/target binding, drift detection, runner cleanup and exact CI provenance. The protected manual workflow permits only the named email-history branch, exact reviewed SHA, first attempt and GitHub-hosted runner, using the existing staging Auth concurrency group and existing protected synthetic-account credentials. Only a sanitized receipt is uploaded.

Security advisors at 13:28:33 UTC report 25 informational RLS-without-policy findings (including the two intentionally private, no-direct-grant new tables) and 11 existing public authenticated-definer warnings. The new public email wrapper is invoker. Existing function identities were checked unchanged; warnings are not silently marked resolved. References: [RLS policy advisory](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy), [definer execution advisory](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable).

Next: one exact-source live A/B/C client qualification, artifact verification and a separate independent postcheck. Installation is not live-client qualification; no full collector/native/device completion is claimed. Use the email-history verifier after this additive install: the earlier standalone preference verifier intentionally rejects the additional public wrapper as unexpected drift.
