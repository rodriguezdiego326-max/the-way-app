# Preferences in the full app export

## Full preference export integration — implemented and tested offline

December 13, 2026. The isolated staging app now uses the v8 full-export collector: 70 categories and 523 allowed fields. It adds communication_preferences with channel, opted_in and updated_at, retaining explicit false values and an empty list when no preferences exist. The former v7 collector remains unchanged.

The new wrapper checks Auth identity before and after collection, aborts on account changes/sign-out/cancellation, permits only the zero-argument preference RPC, validates exact fields/types/unique sorted channels/calendar dates, and enforces aggregate row/byte bounds. Any failed component prevents a partial file. The staging transport restricts the new route to the verified bearer/public schema/empty argument object and caps its response at 16 KiB.

Validation passed: eight combined collector/SDK tests (A/B/C v7 equality, malformed data, foreign arguments/account mismatch, cancellation/retry, account-change event, and large paginated exports); 24 file-delivery tests including exact v8 serialization/cancel/retry/cache cleanup; 14 existing preference SQL/installer/runner/CI groups; nine existing native packaging guard tests. Focused lint, TypeScript checks and the isolated unsigned web build passed. The native bridge in delivery tests is mocked; these are not phone results. The web build used synthetic offline configuration and makes no hosted qualification claim.

The existing v7 signing gate deliberately rejects the v8 manifest until combined hosted qualification and reviewed source binding are completed. No signed build was created or distributed. Build 312, production and both hosted database states were unchanged by this integration. Run 117 remains evidence for the standalone RPC only, not the new combined collector.

Next: qualify this exact combined v8 collector against staging with genuine A/B/C sessions and independent post-run verification; then update native source binding, compile/sign the staging candidate and perform focused device checks. Full A-17 coverage and release readiness remain open.

