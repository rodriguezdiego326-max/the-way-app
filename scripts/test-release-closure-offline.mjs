// Deterministic local suite. No signing, deployment, account login or purchases.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateOfflineSuite} from './release-offline-manifest.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const manifest=JSON.parse(readFileSync(root+'/tests/subscriptions/release-closure/offline-suite.json','utf8'));
const files=validateOfflineSuite(root,manifest);
// Node 24 supports type stripping by default, but parameter properties need
// native TypeScript transformation (for example dataExportFile.ts). Keep
// this explicit so the workflow exercises the same mode as the local suite.
const result=spawnSync(process.execPath,['--experimental-transform-types','--import','./tests/subscriptions/offline-network-guard.mjs','--test','--test-concurrency=2',...files],{cwd:root,stdio:'inherit'});
if(result.error)throw Error('offline_suite_launch_failed');
process.exitCode=result.status??1;
