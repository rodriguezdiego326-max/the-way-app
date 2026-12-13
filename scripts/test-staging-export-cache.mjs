import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,mkdirSync,readFileSync,renameSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
import {verifyAuditPayload,validateContext,verifyUnchangedCleanup,verifyToolchain,buildAuditWeb,exportFiles,checkSource,checkPreservedFiles,CSP} from './audit-staging-export-cache.mjs';

test('CI context rejects wrong repository, event, ref, source, job and credential-bearing environments',()=>{
 const sha='a'.repeat(40),root=resolve('.');
 const env={GITHUB_REPOSITORY:'rodriguezdiego326-max/the-way-app',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/codex/a17-v9-cleanup-integration',GITHUB_SHA:sha,GITHUB_WORKSPACE:root,GITHUB_JOB:'native-cache'};
 validateContext(env,sha,root);
 for(const [key,value] of Object.entries({GITHUB_REPOSITORY:'other/repo',GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/heads/main',GITHUB_SHA:'b'.repeat(40),GITHUB_JOB:'other',GITHUB_WORKSPACE:'/different',SUPABASE_URL:'synthetic',CM_ENV:'synthetic',APP_STORE_CONNECT_KEY_IDENTIFIER:'synthetic',SOLAPATH_EXPORT_CONFIG_B64:'synthetic'})){
  assert.throws(()=>validateContext({...env,[key]:value},sha,root),key);
 }
});
test('cleanup and lifecycle match signed 296; dependency lock matches the qualified v9 source',()=>{
 assert.equal(verifyUnchangedCleanup().length,2);
 assert.throws(()=>verifyUnchangedCleanup(()=>Buffer.from('changed-source')));
 assert.equal(verifyToolchain().length,2);assert.throws(()=>verifyToolchain(()=>Buffer.from('changed-lock')));
});
test('independent host inspection distinguishes exact files, wrong payloads, directories and nested data',()=>{
 const root=mkdtempSync(join(tmpdir(),'native-cache-host-'));
 try{
  const name='solapath-data-export-2026-12-12-'+'a'.repeat(32)+'.json';
  const data={schema:'offline-native-cache-audit',records:[{value:'SYNTHETIC_EXPORT_ONLY'}]};
  writeFileSync(join(root,name),JSON.stringify(data,null,2));
  mkdirSync(join(root,'solapath-data-export-2026-12-11.json'));mkdirSync(join(root,'nested'));
  writeFileSync(join(root,'nested',name),'unrelated');writeFileSync(join(root,'other.txt'),'unrelated');
  assert.deepEqual(exportFiles(root),[name]);checkSource(root,name,data);
  assert.throws(()=>checkSource(root,'../'+name,data));
  writeFileSync(join(root,name),'wrong-payload');assert.throws(()=>checkSource(root,name));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('bundled harness uses actual native Filesystem and unchanged cleanup with explicitly isolated Share callbacks',async()=>{
 const root=mkdtempSync(join(tmpdir(),'native-cache-bundle-'));
 try{
  const destination=join(root,'web'),manifest=await buildAuditWeb(destination);
  assert.equal(manifest.shareBoundary,'SIMULATED_CALLBACKS');
  verifyAuditPayload(manifest);
  for(const mutate of [d=>d.export_manifest.schema_version=8,d=>delete d.export_manifest.table_counts.communication_preferences,d=>d.communication_preferences.pop(),d=>d.communication_email_enrollments.pop()]){
   const changed=structuredClone(manifest);mutate(changed.exportPayload);
   changed.exportPayloadSha256=createHash('sha256').update(JSON.stringify(changed.exportPayload,null,2)).digest('hex');
   assert.throws(()=>verifyAuditPayload(changed));
  }
  assert.equal(manifest.exportVersion,9);assert.equal(manifest.categories,72);assert.equal(manifest.allowedFields,528);
  assert.equal(manifest.formerHouseholdInvitations,1005);assert.equal(manifest.exportPayload.former_household_invitation_history.length,1005);
  assert.equal(manifest.communityCircles,1005);assert.equal(manifest.exportPayload.community_circles.length,1005);assert.equal(manifest.billingDailyUsage,1005);
  assert.equal(manifest.exportPayload.billing_daily_usage.length,1005);
  assert.ok(manifest.inputs.some(x=>x.path.includes('@capacitor/filesystem/dist/esm/index.js')));
  assert.ok(manifest.inputs.some(x=>x.path==='src/lib/dataExportFile.ts'));
  assert.ok(manifest.inputs.some(x=>x.path==='tests/subscriptions/native-cache-audit/share.ts'));
  assert.ok(!manifest.inputs.some(x=>x.path.includes('@capacitor/share/dist')||x.path.includes('supabase')));
  assert.ok(readFileSync(join(destination,'index.html'),'utf8').includes(CSP));
  const js=readFileSync(join(destination,'audit.js'),'utf8');
  assert.ok(!js.includes('axlfbhiedcrefyffmfvs')&&!js.includes('signInWithPassword')&&!js.includes('sb_publishable_'));
  await assert.rejects(buildAuditWeb(destination));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('a moved simulator data container must preserve the same files and bytes at its new path',()=>{
 const root=mkdtempSync(join(tmpdir(),'native-cache-container-'));
 try{
  const first=join(root,'first'),second=join(root,'second');mkdirSync(join(first,'Documents'),{recursive:true});
  writeFileSync(join(first,'Documents/saved.json'),'SYNTHETIC_KEEP');
  const entries=[{path:'Documents/saved.json',sha256:createHash('sha256').update('SYNTHETIC_KEEP').digest('hex')}];
  checkPreservedFiles(first,entries);renameSync(first,second);checkPreservedFiles(second,entries);
  writeFileSync(join(second,'Documents/saved.json'),'changed');assert.throws(()=>checkPreservedFiles(second,entries));
  assert.throws(()=>checkPreservedFiles(second,[{path:'../outside',sha256:entries[0].sha256}]));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test('workflow cannot sign, upload an app, obtain secrets, or target production',()=>{
 const require=createRequire(import.meta.url),yaml=createRequire(require.resolve('eslint/package.json'))('js-yaml');
 const workflow=yaml.load(readFileSync('.github/workflows/staging-export-cache.yml','utf8'));
 const verify=w=>{
  assert.deepEqual(w.permissions,{contents:'read'});assert.deepEqual(Object.keys(w.on),['push']);
  assert.deepEqual(w.on.push.branches,['codex/a17-v9-cleanup-integration']);
  assert.deepEqual(Object.keys(w.jobs),['native-cache']);
  // Inspect executable jobs; watching codemagic.yaml is not a signing command.
  const execution=JSON.stringify(w.jobs);
  for(const forbidden of ['secrets.','id-token','app-store-connect','codemagic','iphoneos','--upload'])assert.ok(!execution.includes(forbidden),forbidden);
  const steps=w.jobs['native-cache'].steps;
  assert.equal(steps[0].with['persist-credentials'],false);
  const compile=steps.find(s=>s.name==='Compile unsigned simulator application').run;
  assert.ok(compile.includes('CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO'));
  const artifact=steps.find(s=>s.uses?.startsWith('actions/upload-artifact@'));
  assert.ok(!artifact.with.path.includes('.app'));
 };
 verify(workflow);
 for(const change of [w=>w.jobs['native-cache'].steps.push({run:'codemagic build'}),
  w=>w.jobs['native-cache'].env={TOKEN:'${{ secrets.TOKEN }}'},w=>w.on.push.branches=['main'],
  w=>w.permissions['id-token']='write',w=>w.jobs['native-cache'].steps.find(s=>s.name==='Compile unsigned simulator application').run='xcodebuild CODE_SIGNING_ALLOWED=YES']){
  const altered=structuredClone(workflow);change(altered);assert.throws(()=>verify(altered));
 }
});
