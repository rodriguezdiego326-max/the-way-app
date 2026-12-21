# Session-aware customer deletion route — isolated integration review

December 20, 2026. Not a deployable release approval. Do not merge or publish a customer route independently of its approved database pair.

This branch promotes the previously live-qualified handler to the real `supabase/functions/delete-account/index.ts` source path without modifying a byte (Git blob `50dc2be0a7e2269b9a719c5e64382bd6a047a6d0`). Its original qualification used a guarded isolated Staging test gateway; it did not deploy this customer endpoint. The old runtime remains an exact historical test fixture (`d548489edb0ef4eff2bc39876fb30f58ab6f6d2c`). The previous A-19/A-20 tests continue to run against that historical implementation; they must not be described as new runtime qualification.

`paired-runtime.test.mjs` exercises the actual promoted path with synthetic adapters and no network. It checks byte parity, existing gateway config, method/auth/session checks, spoofed input refusal, the ordered paired RPC and Auth removal, fail-closed behavior on absent RPC/nonboolean output/timeout, lease conflict and explicit-vs-ambiguous Auth failure. SQL source strings are reviewed contracts, not an installed grant result. Run on Node 24 with the offline guard:

```sh
node --import ./tests/subscriptions/offline-network-guard.mjs --test tests/subscriptions/release-host/customer-closure/paired-runtime.test.mjs
```

The live-host installation remains separate. The old legacy data function, session-bound RPC, release-attempt RPC, pending status, profile trigger and both Ask procedures must be installed as one reviewed database change; reviewed handler and JWT gateway must match before any request is admitted. Do not replay full migration histories, expose service credentials, or grant the old routine to clients. Before rollout require exact table/field/FK inventory, session predicate, source and effective ACL readback, tested teardown, old caller inventory, active closure lease handling, and approved retention/support process. Never roll back deletion by restoring erased user data. During a half-installed or mismatched pair leave the endpoint unavailable. No production deployment or automatic workflow trigger is authorized by this review.
