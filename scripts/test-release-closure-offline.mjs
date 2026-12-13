// Deterministic local suite. No signing, deployment, account login or purchases.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
const manifest=JSON.parse(readFileSync(root+'/tests/subscriptions/release-closure/offline-suite.json','utf8'));
if(manifest.scope!=='offline_only_not_live_release_qualification'||!Array.isArray(manifest.testFiles)||
 manifest.testFiles.some(p=>! /^(scripts|tests\/subscriptions)\/[a-z0-9/-]+(?:\.test)?\.mjs$/.test(p)))throw Error('invalid_offline_suite');
const result=spawnSync(process.execPath,['--import','./tests/subscriptions/offline-network-guard.mjs','--test','--test-concurrency=2',...manifest.testFiles],{cwd:root,stdio:'inherit'});
if(result.error)throw Error('offline_suite_launch_failed');
process.exitCode=result.status??1;
