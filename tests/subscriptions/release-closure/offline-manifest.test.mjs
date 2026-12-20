// Exercise the real local runner in a disposable checkout; no real build,
// installed dependencies, provider, database, checkout or hosted request.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,symlinkSync,existsSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const manifestPath='tests/subscriptions/release-closure/offline-suite.json';
const runnerPath='scripts/test-release-closure-offline.mjs';
const validatorPath='scripts/release-offline-manifest.mjs';
const guardPath='tests/subscriptions/offline-network-guard.mjs';
const selected='tests/subscriptions/selected.test.mjs';
const unlisted='tests/subscriptions/unlisted.test.mjs';
const schema={schemaVersion:1,scope:'offline_only_not_live_release_qualification'};
function fixture(t,manifest){
  const dir=mkdtempSync(join(tmpdir(),'solapath-offline-manifest-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  mkdirSync(join(dir,'scripts'),{recursive:true});
  mkdirSync(join(dir,'tests/subscriptions/release-closure'),{recursive:true});
  for(const p of [runnerPath,validatorPath,guardPath]){
    if(existsSync(join(root,p)))copyFileSync(join(root,p),join(dir,p));
  }
  writeFileSync(join(dir,manifestPath),JSON.stringify(manifest));
  writeFileSync(join(dir,selected),"import {test} from 'node:test'; import {writeFileSync} from 'node:fs'; test('selected only',()=>writeFileSync('selected-ran','1'));\n");
  // A deliberately discoverable test that must never run implicitly.
  writeFileSync(join(dir,unlisted),"import {test} from 'node:test'; import {writeFileSync} from 'node:fs'; test('not selected',()=>writeFileSync('unlisted-ran','1'));\n");
  const execute=()=>spawnSync(process.execPath,[runnerPath],{cwd:dir,env:{PATH:process.env.PATH??''},encoding:'utf8',timeout:10000});
  return {dir,execute};
}
function denied(f){
  const r=f.execute();assert.equal(r.error,undefined);
  assert.notEqual(r.status,0,'invalid manifests must fail before running any test');
  assert.equal(existsSync(join(f.dir,'selected-ran')),false);
  assert.equal(existsSync(join(f.dir,'unlisted-ran')),false);
}
test('an empty manifest must not trigger Node test autodiscovery',t=>denied(fixture(t,{...schema,testFiles:[]})));
test('duplicate selected paths fail instead of silently reusing or repeating evidence',t=>denied(fixture(t,{...schema,testFiles:[selected,selected]})));
test('a missing path fails before even a valid earlier test can execute',t=>denied(fixture(t,{...schema,testFiles:[selected,'tests/subscriptions/missing.test.mjs']})));
test('wrong schema version and absent version both fail',t=>{
  denied(fixture(t,{...schema,schemaVersion:2,testFiles:[selected]}));
  denied(fixture(t,{scope:schema.scope,testFiles:[selected]}));
});
test('wrong scope and malformed path fail before executing tests',t=>{
  denied(fixture(t,{...schema,scope:'live',testFiles:[selected]}));
  denied(fixture(t,{...schema,testFiles:[selected,'tests/subscriptions/../other.test.mjs']}));
  denied(fixture(t,{...schema,testFiles:[selected,'tests/subscriptions//selected.test.mjs']}));
  denied(fixture(t,{...schema,testFiles:[selected,selected+'\n']}));
  denied(fixture(t,{...schema,testFiles:[selected,42]}));
});
test('a symlinked file or directory is not an allowed manifest selection',t=>{
  const f=fixture(t,{...schema,testFiles:[selected,'tests/subscriptions/link.test.mjs']});
  symlinkSync(join(f.dir,unlisted),join(f.dir,'tests/subscriptions/link.test.mjs'));
  denied(f);
  const d=fixture(t,{...schema,testFiles:[selected,'tests/subscriptions/link-dir/unlisted.test.mjs']});
  symlinkSync(join(d.dir,'tests/subscriptions'),join(d.dir,'tests/subscriptions/link-dir'),'dir');
  denied(d);
});
test('valid selection executes only the named regular file',t=>{
  const f=fixture(t,{...schema,testFiles:[selected]});const r=f.execute();
  assert.equal(r.status,0,r.stderr);assert.equal(existsSync(join(f.dir,'selected-ran')),true);
  assert.equal(existsSync(join(f.dir,'unlisted-ran')),false);
});
test('manifest runner can load real TypeScript parameter properties without a transpiler package',t=>{
  const f=fixture(t,{...schema,testFiles:[selected]});
  writeFileSync(join(f.dir,'tests/subscriptions/parameter-property.ts'),
    "export class QualifiedFile { constructor(readonly content: string) {} }\n");
  writeFileSync(join(f.dir,selected),
    "import {test} from 'node:test'; import assert from 'node:assert/strict'; import {QualifiedFile} from './parameter-property.ts'; test('native TS transform',()=>assert.equal(new QualifiedFile('expected').content,'expected'));\n");
  const r=f.execute();assert.equal(r.error,undefined);assert.equal(r.status,0,r.stdout+r.stderr);
});
test('existing network guard makes a caught attempted fetch fail the local runner without contacting a host',t=>{
  const f=fixture(t,{...schema,testFiles:[selected]});
  writeFileSync(join(f.dir,selected),"import {test} from 'node:test'; test('blocked',()=>{try{fetch('https://offline.invalid')}catch{}});\n");
  const r=f.execute();assert.notEqual(r.status,0);assert.match(r.stdout+r.stderr,/offline_network_attempt_blocked/);
});
const reviewed=[
  'activity-badge-login-363','app-login-shell-363','app-stale-callbacks-363',
  'parallel-read-continuity-363','ask-history-ui','ask-reply-continuity','ask-start','extended-export',
  'interrupted-ask-help','membership-pages','offline-account-download','offline-account-interruptions',
  'offline-file-size','offline-membership-continuity','offline-screen-continuity','offline-source-review',
  'owner-source-screen','unified-customer-offline','reflection-login-363','today-owned-writes-363'
];
test('persistent suite enumerates every explicitly reviewed release-host test and the manifest contract',()=>{
  const manifest=JSON.parse(readFileSync(join(root,manifestPath),'utf8'));
  for(const name of reviewed)assert.ok(manifest.testFiles.includes('tests/subscriptions/release-host/'+name+'.test.mjs'),name);
  assert.ok(manifest.testFiles.includes('tests/subscriptions/release-closure/offline-manifest.test.mjs'));
  assert.equal(manifest.testFiles.length,new Set(manifest.testFiles).size);
});
test('workflow provisions the pinned version of the reviewed Pillow dependency and explicitly runs all three synthetic image suites',()=>{
  const workflow=readFileSync(join(root,'.github/workflows/release-four-areas-offline.yml'),'utf8');
  const requirements=readFileSync(join(root,'tests/subscriptions/release-host/review-requirements.txt'),'utf8');
  assert.match(requirements,/^Pillow==13\.0\.0$/m);
  assert.match(workflow,/python3 -m venv.*solapath-review/s);
  assert.match(workflow,/--only-binary=:all:.*--no-deps.*review-requirements\.txt/s);
  assert.match(workflow,/unittest test_review_screens test_review_metadata test_review_public_metadata/);
  const draft=readFileSync(join(root,'tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md'),'utf8');
  assert.match(draft,/unittest test_review_screens test_review_metadata test_review_public_metadata/);
  assert.match(draft,/24 synthetic review checks/);
});
