# Final activity verification — 2026-12-03

Reporting endpoint deployed and tracked; 18 isolated SQL checks passed. Live SQL role/claim simulations and catalog ACL checks passed. Real owner+MFA browser in Bolt preview loaded report successfully, refreshed and navigated out/back successfully. Returned production, active hourly schedule, latest cron task succeeded at 03:00 America/Chicago, one retained accepted stage, zero other stages. Read-only manual-request count stayed at 2.

Website source review fixed controller ownership cleanup, missing-client loading, monotonic lifecycle generation, and Overview copy scope. Bolt final reported checks: 19/19 rendered tests (11 activity real-client/mock-fetch, 6 existing send control, 2 deferred-adapter regressions). 39 activity validator + 96 send helper + 66 filter assertions passed. Lint zero errors, 2 existing warnings; typecheck clean. Website build passed after final production changes; last change added tests only, targeted typecheck and tests passed, no further full build.

Deferred test A resolves older read with newer pending, then unmounts and verifies newer AbortSignal aborted. Test B resolves newest then oldest and verifies rendered newest retained. Temporary probe removed. Mock transport corrected to reject Promise on abort rather than throw during event dispatch.

Files in Bolt: src/lib/ownerActivity.ts, src/components/OwnerActivityPanel.tsx, src/components/OwnerDashboard.tsx, scripts/reminder-test-setup.ts, scripts/owner-activity.test.mts, scripts/owner-activity.component.test.tsx, scripts/owner-activity.adapter.test.tsx, vitest.config.ts.

Website Activity panel remains UNPUBLISHED. No sender/schedule/rollout changes and no notifications triggered by this task.
