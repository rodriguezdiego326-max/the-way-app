import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {APP,BRANCH,CONTROL_BRANCH,REPOSITORY,COMMIT,IPA,WORKFLOWS,validateRequest,startPayload,validateApp,validateBuild,
 validateChallenge,extractEvidence,createApi,selectExisting,poll} from './codemagic-api-332.mjs';
const ID='a'.repeat(24),TOKEN='synthetic-secret-not-a-real-token';
const fixture=()=>({id:ID,app_id:APP,workflow:{id:WORKFLOWS.deliver,source:'file'},branch:BRANCH,
 commit:{hash:COMMIT},status:'finished',remote_access_enabled:false});
test('the real CLI entry point executes and fails when a live request has no token',()=>{
 const directory=mkdtempSync(join(tmpdir(),'codemagic-cli-'));
 const request=join(directory,'.github','codemagic-332-request.json');
 const options={cwd:directory,encoding:'utf8',timeout:5000,env:{GITHUB_ACTIONS:'true',
  GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:'refs/heads/'+CONTROL_BRANCH,GITHUB_EVENT_NAME:'push'}};
 const args=[fileURLToPath(new URL('./codemagic-api-332.mjs',import.meta.url)),'--launch'];
 try{
  mkdirSync(join(directory,'.github'));
  writeFileSync(request,JSON.stringify({schemaVersion:1,operation:'offline',requestId:'cli-offline-check'}));
  const offline=spawnSync(process.execPath,args,options);
  assert.equal(offline.status,0);assert.match(offline.stdout,/OFFLINE_CONFIGURATION_ONLY/);
  writeFileSync(request,JSON.stringify({schemaVersion:1,operation:'deliver',requestId:'cli-existing-check',existingBuildId:ID}));
  const live=spawnSync(process.execPath,args,options);
  assert.equal(live.status,1);assert.match(live.stdout,/missing_codemagic_api_token/);
 }finally{rmSync(directory,{recursive:true,force:true})}
});
test('only the fixed app, branch, workflow and reviewed commit can be launched',()=>{
 const p=startPayload('deliver','build-341-test-request');
 assert.deepEqual(p.inputs,{reviewed_commit:COMMIT});assert.equal(p.branch,BRANCH);assert.equal(p.workflow_id,WORKFLOWS.deliver);
 for(const r of [{schemaVersion:1,operation:'production',requestId:'valid-request'},
  {schemaVersion:1,operation:'deliver',requestId:'valid-request',branch:'main'},
  {schemaVersion:1,operation:'deliver',requestId:'bad\nrequest'}])assert.throws(()=>validateRequest(r));
 assert.throws(()=>startPayload('offline','valid-request'));
});
test('API preflight rejects another repository or archived application',()=>{
 const a={id:APP,team_id:ID,archived:false,repository:{url:'https://github.com/rodriguezdiego326-max/the-way-app.git'}};
 validateApp(a);assert.throws(()=>validateApp({...a,archived:true}));
 assert.throws(()=>validateApp({...a,repository:{url:'https://github.com/another/repo'}}));
});
test('completed builds must match the reviewed commit and owner workflow',()=>{
 validateBuild(fixture(),'deliver',ID);
 for(const change of [{app_id:ID},{branch:'main'},{commit:{hash:'f'.repeat(40)}},{commit:null},{tag:'v1'},
  {remote_access_enabled:true},{workflow:{id:'production',source:'file'}}])assert.throws(()=>validateBuild({...fixture(),...change},'deliver',ID));
 validateBuild({...fixture(),status:'queued',commit:null},'deliver',ID);
});
test('replayed requests reuse exactly one matching build; ambiguous or partial inventories stop',()=>{
 assert.equal(selectExisting({data:[fixture()],cursor:null},'deliver').id,ID);
 assert.equal(selectExisting({data:[],cursor:null},'deliver'),null);
 assert.throws(()=>selectExisting({data:[fixture(),fixture()],cursor:null},'deliver'));
 assert.throws(()=>selectExisting({data:[],cursor:'more'},'deliver'));
});
test('public challenge is bound to this exact artifact and commit',()=>{
 const c={commit:COMMIT,build:341,ipa:IPA,pub:'A'.repeat(563)};validateChallenge(c);
 assert.deepEqual(extractEvidence('OWNER_PUBLIC_CHALLENGE '+JSON.stringify(c)).challenge,c);
 for(const change of [{build:342},{commit:'f'.repeat(40)},{ipa:'e'.repeat(64)},{pub:'bad'},{secret:'forbidden'}])
  assert.throws(()=>validateChallenge({...c,...change}));
 assert.deepEqual(extractEvidence('untrusted commands and arbitrary log content'),{});
});
test('only credential-free, validated result fields leave the log parser',()=>{
 const r={status:'OWNER_ONLY_TESTFLIGHT_DELIVERED',deliveryCommit:COMMIT,buildNumber:341,ipaSha256:IPA,
  processingState:'VALID',internalBuildState:'IN_BETA_TESTING',buildAudienceType:'INTERNAL_ONLY',appleUploads:1,individualTesters:0,
  audience:{testerCount:1,internalOnly:true,automaticDistribution:false},privateExtra:TOKEN};
 const result=extractEvidence(JSON.stringify(r));assert.equal(result.delivery.buildNumber,341);
 assert.equal(JSON.stringify(result).includes(TOKEN),false);
 assert.throws(()=>extractEvidence(JSON.stringify({...r,appleUploads:2})));
});
test('failure diagnostics retain only bounded verifier markers',()=>{
 const d=extractEvidence('OWNER_ENVELOPE_AUTHENTICATED\nTraceback (most recent call last):\nAssertionError\nunrelated '+TOKEN);
 assert.deepEqual(d.diagnostic.lines,['OWNER_ENVELOPE_AUTHENTICATED','Traceback (most recent call last):','AssertionError']);
 assert.equal(JSON.stringify(d).includes(TOKEN),false);
});
test('API token is sent only in the fixed-origin header and never follows redirects',async()=>{
 let call;
 const api=createApi(TOKEN,{fetcher:async(url,options)=>{call={url,options};return new Response('{"data":{"id":"'+ID+'"}}',{status:202})}});
 await api('POST','/api/v3/apps/'+APP+'/builds',startPayload('deliver','valid-request'));
 assert.equal(call.url,'https://codemagic.io/api/v3/apps/'+APP+'/builds');
 assert.equal(call.options.headers['x-auth-token'],TOKEN);assert.equal(call.options.redirect,'error');
 assert.equal(call.options.body.includes(TOKEN),false);
 await assert.rejects(()=>api('POST','/api/v3/apps/other/builds',{}));
 await assert.rejects(()=>api('POST','/api/v3/apps/'+APP+'/builds',{...startPayload('deliver','valid-request'),environment:{variables:{KEY:TOKEN}}}));
});
test('uncertain build creation is never retried and exceptions never expose tokens',async()=>{
 let calls=0;
 const api=createApi(TOKEN,{fetcher:async()=>{calls++;throw Error(TOKEN)}});
 await assert.rejects(()=>api('POST','/api/v3/apps/'+APP+'/builds',startPayload('deliver','valid-request')),/^Error: api_launch_uncertain$/);
 assert.equal(calls,1);
});
test('GET transients retry within a bound while authentication failures stop immediately',async()=>{
 let calls=0;
 const api=createApi(TOKEN,{fetcher:async()=>{calls++;return new Response('bad',{status:503})},pause:async()=>{}});
 await assert.rejects(()=>api('GET','/api/v3/apps/'+APP),/codemagic_http_503/);assert.equal(calls,3);
 calls=0;
 const denied=createApi(TOKEN,{fetcher:async()=>{calls++;return new Response(TOKEN,{status:401})}});
 await assert.rejects(()=>denied('GET','/api/v3/apps/'+APP),/^Error: codemagic_http_401$/);assert.equal(calls,1);
});
test('missing credentials stop before any network call',()=>{
 assert.throws(()=>createApi(''),/missing_codemagic_api_token/);
});
test('a finished build waits for its delayed verified receipt without launching again',async()=>{
 const original=process.cwd(),directory=mkdtempSync(join(tmpdir(),'codemagic-poll-'));
 let logs=0,pauses=0;
 const api=async(method,path)=>{
  assert.equal(method,'GET');
  if(path.endsWith('/actions?page_size=100'))return {data:[{id:'step-1',type:'script',finished_at:'2026-12-14'}],total_pages:1};
  if(path.includes('/log?')){
   logs++;
   return {data:logs===1?{state:'pending'}:{state:'available',text:JSON.stringify({
    status:'READ_ONLY_OWNER_INVENTORY_VERIFIED',deliveryCommit:COMMIT,
    sourceCommit:'dcce1576e98d285108e8fa50bd764635408c8636',appleUploads:0,mutations:0,targetBuildPresent:false})}};
  }
  return {data:{...fixture(),workflow:{id:WORKFLOWS.inspect,source:'file'}}};
 };
 try{
  process.chdir(directory);
  await poll(api,{buildId:ID,operation:'inspect'},false,{pause:async()=>{pauses++}});
  assert.equal(logs,2);assert.equal(pauses,1);
 }finally{process.chdir(original);rmSync(directory,{recursive:true,force:true})}
});

