# SOLAPATH staging candidate — assembly and exact-source CI evidence

Record date: December 9, 2026, Central time. This packet is assembled from commit `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4` (tree `e4980c6ee831255a58c4c7397b319b015591b79f`). Every assembler input matched the pinned Git source byte-for-byte before assembly.

## Result

- Host: 16 generated TypeScript modules, including the actual `index.ts`, `notifications.ts`, and `worker.ts` entrypoints. All local relative imports resolve inside the host package. Directly copied wrapper and public trust-root bytes match the pinned source.
- Database: 14 modules in the declared order. Every module's size/hash and both output hashes match the generated database manifest. The complete candidate SQL also matches independent concatenation of the pinned Git module bytes.
- Direct Library policy: separately copied under `db/separate-library`, with its own manifest and check script. It is excluded from the 14-module SQL candidate; its default switch remains OFF.
- **Host Deno typecheck PASS in existing exact-source GitHub CI:** all three assembled entrypoints passed in run [48459024440](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48459024440), job [148854370933](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/48459024440/job/148854370933), step 10, “Assemble and typecheck authenticated release host.” Logs confirm the exact source commit, Deno 2.9.9, and a `Check` line for each entrypoint. The local runtime has no Deno executable; no CLI was installed and no duplicate check or CI run was triggered.
- No SQL, host entrypoint, live endpoint, hosted scenario, environment change, deployment, or app build was executed.

## Tools and actual assembly commands

Node v24.22.3; Python 3.12.16; git version 2.56.1. Deno: unavailable.

Commands ran from `/workspace/scratch/568817f6acf3/solapath`, both with exit code 0:

```bash
/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node /workspace/scratch/568817f6acf3/solapath/scripts/assemble-subscription-release-host.mjs /workspace/scratch/568817f6acf3/solapath-staging-2026-12-09/host
/opt/codex/runtimes/codex-primary-runtime/dependencies/node/bin/node /workspace/scratch/568817f6acf3/solapath/scripts/assemble-subscription-release-db.mjs /workspace/scratch/568817f6acf3/solapath-staging-2026-12-09/db
```

## SHA-256 summary

| Artifact | SHA-256 |
|---|---|
| host/manifest.json | 818a5b83f4ee6dbbedddaaa44081e051de922ea520cb29416963eff5607b1895 |
| db/candidate.sql | d550644492cf86bfadc2c8235c1c9eaeb19b0d1143ed433bf6c46ac30e72465c |
| db/emergency-disable.sql | da6cd609039ee2a51a03141a2c08ed1d25e06d7cf1ab39a4ee90006924652d80 |
| db/manifest.json | 2378fd2fec2377cbd4fb98c376c7efbbdc65e9b9815cab5ab18b4a95bc41bbad |
| db/separate-library/direct-library-rights.sql | 7ffe1b0b54d001d756e530dc0c08457e503c76cea23ec4bc9c4ca051b0253a0b |
| db/separate-library/direct-library-rights-checks.sql | db29437442e9d71f06249fa960c6480af5cccecae1990390f5b13db4cc46953e |

`package-evidence.json` records every input source hash, all output file hashes, actual assembly commands/results, local tool versions, and the verified remote typecheck receipt. Assembly and CI typechecking do not establish hosted qualification; no hosted scenario has been executed in this milestone.

## Existing exact-source CI typecheck

The `SOLAPATH subscription entitlement policy` push run for commit `8c0b1ce86f39f3e6b9df9f28ff7f1c3d65168fc4` completed successfully. Its job and the specific assembly/typecheck step both report SUCCESS. The log confirms Node v22.23.5, npm 10.9.9, and Deno 2.9.9 (the workflow requests `v2.x`), then executes:

```bash
node scripts/assemble-subscription-release-host.mjs "$RUNNER_TEMP/subscription-release-host"
deno check "$RUNNER_TEMP/subscription-release-host/index.ts" "$RUNNER_TEMP/subscription-release-host/notifications.ts" "$RUNNER_TEMP/subscription-release-host/worker.ts"
```

The log reports `Check` for all three entrypoints at approximately 2026-12-10 02:46:02 UTC (December 9, 2026, 8:46 PM Central). This is an existing remote typecheck, not a local check or a hosted endpoint execution.

The CI checkout, local source inputs, and checked-in assembler all identify the same exact commit. The assembler uses fixed input files and string transformations, with no timestamp or environment-derived content. All 16 local generated module byte sequences were independently compared with those exact source transformations, and their recorded manifest hashes match. CI did not publish a remote output digest; the package-to-CI linkage therefore rests on exact source plus deterministic assembly, not an independently downloaded CI artifact checksum. The local output manifests and SQL hashes are unchanged.

## Dependency identity and bootstrap limit

The exact-source npm `package.json` and `package-lock.json` are included under `dependencies/` and inventoried in `package-evidence.json`. Their SHA-256 digests are respectively `422ee443803a3d9c741168c6496e9f6af993e2c626d68b612ed4d0d87225826b` and `d5c207306d6090566f14b5b32f845c12865d898c0f2b1969fad53fe03d07db68`. This is not an independently captured Deno lockfile.

Docker is also unavailable in the local preparation environment. The existing isolated database workflow replays the complete migration history, which contains live-target schedules and triggers, without an explicit egress guard. It was not retriggered. Its historical pass does not prove outbound integration isolation; the safe prerequisite bootstrap and disposable dry-run remain unfinished. Project creation must not automatically deploy these candidates or replay historical migrations.

## Subsequent environment setup

After the assembly phase above, Supabase completed creation of the separate `solapath-subscription-staging` project, reference `ovtkhdsvbkvqjbkujrqw`. A subsequent metadata read reported ACTIVE_HEALTHY; application-table, Edge Function, and migration inventories were empty. [Environment evidence](STAGING-ENVIRONMENT-2026-12-09.json) records that separate action, the $10/month quote plus possible usage, and the still-unqualified bootstrap. No SQL, deployment, or hosted scenario followed. These metadata reads do not extend the artifact typecheck/assembly evidence into hosted qualification.
