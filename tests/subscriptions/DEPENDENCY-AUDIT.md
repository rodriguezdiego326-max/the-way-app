# Dependency audit — 2026-12-09

**December 12 update:** the [four-area candidate](RELEASE-FOUR-AREAS-2026-12-12.md) resolves the development-only tar finding with a scoped `@capacitor/cli` override to tar 8.0.2. All production lock entries are unchanged. Six checks exercise the resolved package and actual CLI extraction of all five bundled templates under Node 22.24.0; the broader 504-test manifest, typecheck, lint and web build pass. The [fresh audit](evidence/DEPENDENCY-AUDIT-2026-12-12.json) reports zero findings at every severity. This tested override is outside the CLI's upstream tar 7 range and has no new signed/native artifact evidence. The December 9 results and file hashes below remain historical; they do not describe this changed lockfile.

Status: the selected dependency files were included in the validated and signed Build 281; the owner reports its focused offline/reconnection retest PASS in [BUILD-281-VALIDATION.md](BUILD-281-VALIDATION.md). Their SHA-256 values still match this audit record. The development-only tar finding remains open. This update does not rerun the advisory audit, approve a release exception, or establish that any flagged package was exploited in the installed app.

## Evidence and result

The baseline is source 5098dc49fb198c676bf51958e4d148f6b2ef736a. The complete npm audits and identity manifest are retained in [baseline evidence](evidence/dependency-audit-baseline.json), [candidate evidence](evidence/dependency-audit-candidate.json), and the [audit manifest](evidence/dependency-audit-manifest.json). They contain advisory/package metadata, not credentials or customer records.

| Audit inventory | Low | Moderate | High | Critical | Affected production packages |
|---|---:|---:|---:|---:|---:|
| Baseline lockfile | 2 | 9 | 14 | 1 | 1 |
| Selected candidate lockfile | 0 | 0 | 1 | 0 | 0 |

These are npm package-level advisory summaries, not counts of independently exploitable app paths. Production scope is determined by checking the vulnerable node paths from the complete audit against the selected lockfile: the sole remaining affected node is marked development-only. Advisory results can change over time.

Selected file SHA-256 values:

| File | SHA-256 |
|---|---|
| package.json | 422ee443803a3d9c741168c6496e9f6af993e2c626d68b612ed4d0d87225826b |
| package-lock.json | d5c207306d6090566f14b5b32f845c12865d898c0f2b1969fad53fe03d07db68 |

Reproduce with `npm audit --package-lock-only --ignore-scripts --json`; `--omit=dev` separately limits the audit to production dependencies. A nonzero audit exit status is expected while the documented tar advisory remains. Do not suppress that result or describe this candidate as having zero total findings.

## Selected updates and compatibility

Only two declared direct ranges change: Vite from ^5.4.2 to exact **6.4.6**, and Capacitor CLI from ~8.5.3 to exact **8.6.3**. The other dependency updates satisfy existing declared ranges. No npm audit --force, unsupported transitive override, or vendored patch was used.

Notable resolved versions are ws 8.23.1, cross-spawn 7.1.2, plugin-react 4.7.0, ESLint 9.39.5, typescript-eslint 8.75.0, and sucrase 3.35.1. Native runtime packages remain @capacitor/core 8.5.0, @capacitor/ios 8.5.3, and @capacitor/android 8.5.3. Apple's server library remains 3.1.0 and jsdom remains 26.1.0.

Vite 6 accepts Node 22, and plugin-react 4.7.0 explicitly accepts Vite ^6.0.0. Vite 6.4.4 was evaluated and rejected after its release-specific query-bypass advisory appeared in the fresh audit; 6.4.6 clears it. Existing SOLAPATH Vite configs do not customize resolve.conditions, use SSR, or configure Sass. The [Vite migration guide](https://v6.vite.dev/guide/migration) still requires attention to CommonJS and HTML behavior: validate the actual build, asset copying, relative paths and crossorigin stripping instead of assuming package resolution proves compatibility.

CLI 8.6.3 retains the existing native major and requires Node 22. No platform migration is part of this dependency change. [Capacitor's runtime update guidance](https://next.capacitorjs.com/docs/v8/basics/workflow) calls for aligned Core/iOS/Android versions; the existing patch-level runtime difference was not expanded. Lint/typecheck, app/subscription checks, source/dist verification, native synchronization, signed build, and packaged-asset validation completed for Build 281; the owner then reported focused checks 5A–5C PASS. [Build evidence](BUILD-281-VALIDATION.md) defines that scope. Earlier tests remain attached to their own installations; the focused retest is not a full new-build device suite.

## Remaining development-tool finding

**tar 7.5.24 remains unresolved.** Capacitor CLI 8.6.3 declares tar ^7.5.3, while the reported extraction fixes require tar 8.x. Registry metadata checked on this date shows even Capacitor CLI 9.1.1 still declares tar ^7.5.3 and additionally requires Node 24. A native major upgrade would not resolve this finding. Forcing tar 8 outside the upstream dependency range was not performed.

Inspected Capacitor CLI code uses tar extraction for packaged native templates and SPM template generation. This does not demonstrate an in-app untrusted-upload extraction route. Preserve lockfile integrity, use the intended trusted build pipeline, and do not extract untrusted templates. The advisory remains open pending an upstream-compatible fix or a separately reviewed and tested dependency strategy. This record does not approve a release exception.

The original production-classified ws finding came through Supabase Realtime. SOLAPATH's Vite configuration aliases ws to its browser shim and Supabase prefers native WebSocket, so a shipped iPhone exploit was not established. The compatible update still removes that dependency finding. The registry-critical cross-spawn finding was development-only and Windows-specific; its maintainer labels it high. Severity counts above follow npm's output, not an assertion of customer compromise.

## Primary references

- [ws advisory](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr): patched in 8.23.0.
- [cross-spawn advisory](https://github.com/moxystudio/node-cross-spawn/security/advisories/GHSA-w3gc-668g-rf8f): patched in 7.1.1.
- [Vite/launch-editor advisory](https://github.com/vitejs/launch-editor/security/advisories/GHSA-587h-7wmj-h5pm): affected Vite versions include <=6.4.3.
- [Vite 6.4.4 regression advisory](https://github.com/vitejs/vite/security/advisories/GHSA-8g5g-mxqh-grgj): patched in 6.4.5.
- [Capacitor 8 support requirements](https://capacitorjs.com/docs/v8/main/reference/support-policy).
- [Example remaining tar advisory](https://github.com/isaacs/node-tar/security/advisories/GHSA-7c32-79xj-j3jp): patched in 8.0.2; the retained audit lists additional extraction advisories.
- Exact published package constraints: [Vite 6.4.6](https://registry.npmjs.org/vite/6.4.6), [plugin-react 4.7.0](https://registry.npmjs.org/@vitejs/plugin-react/4.7.0), [Capacitor CLI 8.6.3](https://registry.npmjs.org/@capacitor/cli/8.6.3).
