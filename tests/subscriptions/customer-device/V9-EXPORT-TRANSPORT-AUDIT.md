# V9 customer-device direct transport contract — 2026-12-21

Review-only companion to exact unsigned candidate [8bd98668e8ff676a73bfc8d64b7e325cf1641295](https://github.com/rodriguezdiego326-max/the-way-app/commit/8bd98668e8ff676a73bfc8d64b7e325cf1641295). Does not change build instructions, runtime, native fixture scope, provider/commerce flags or live records.

## Independent new qualification

Node 24.24.0, local in-process synthetic transport, no network. Run from repository root:
`node --test tests/subscriptions/customer-device/v9-export-transport-audit.test.mjs`

4/4 top-level tests passed. Derived 49 distinct direct table request specifications from actual `dataExport.ts` and `dataExportPersonal.ts` (not an invented constant list). Three synthetic actors (pinned owner, adult, nonmember) test both accepted first and second page requests and rejection before transport of wrong owner, foreign household and duplicate owner filters; all six no-argument v9 projections independently reject caller-selected profile ID. Nonmember is denied the five family-scoped direct requests before transport. Includes exact ordering fields and projections, credential omission and redirect denial. This is not an end-to-end export or real authentication test.

Exact input Git blob IDs:
- customer-network-v2.mjs: 26addcb59699e0372bf95d5ba0713b0f8fdf4953
- src/lib/dataExport.ts: 1823a66117211ff27974a0027bb2118388ac0c3d
- src/lib/dataExportPersonal.ts: 8ea0a7819f2bef8c3d4939b1da05c1e7e12c71aa

Read-only intended-host Staging V2 function catalog at approximately 00:07 Central: all 6/6 v9 public export RPCs found with no arguments, authenticated execute true and anon execute false. The four private projection paths for push, billing, community and former household call the session-aware actor helper; the email and preferences private implementations check signed claim/session/user and the active actor bridge. This was definition/privilege inspection, not actual signed API exercise or a substitute for the earlier disposable Auth suite. No user rows accessed.

The independently running unsigned native workflow [50740195168](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50740195168) completed successfully: exact locked SDK synthetic requests, web/native packaging, unsigned arm64 simulator/device checks. This evidence is distinct from this four-test audit and does not prove an installed app. The workflow's 364 identifier is an unsigned placeholder; it is not an Apple-reserved or delivered build. An owner-only signed Staging candidate requires a real pinned fixture allowlist/key, hosted fixture gates, audience and per-run cap, runtime device checks, and cleanup. Fixture-only package disables StoreKit and cannot supply App Review purchase screenshots, production provider validation or paid lifecycle evidence.

No CI dispatch, paid Codemagic run, deployment, purchase, account mutation or release submission was performed by this audit.

## Subsequent actual hosted v9 verification (separate run)

[50740530963](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/50740530963), job 156574423610, [69b1fdf5](https://github.com/rodriguezdiego326-max/the-way-app/commit/69b1fdf5c5562ec28a452d0f8242ea2ff9017cdc) completed at 00:09:20 Central, HTTP 200, ok/clean true, 8/8 grouped checks: two actual signed fixture logins, all six own-scope RPCs, all six spoofed subject arguments denied, all six active closure lease denials, all six after exact lease removal, all six persistent pending-auth denials, all six ended signed session denials, surviving fixture and paused commerce. Independent read-only postflight confirmed the one-use endpoint's exact v2 deny-all 403 body with gateway JWT verification true; 4 Auth users and 4 profiles, 0 matching exact-run fixture users, 0 pending/in-flight closures, 0 customer Sandbox windows, billing release false. No fixture records or service credentials read. Hosted result is distinct from native transport audit and unsigned native package check; it does not qualify signed iPhone, production paid service, or App Review.
