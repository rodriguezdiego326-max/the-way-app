import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,verify,randomBytes,createCipheriv} from 'node:crypto';
import {APP,GROUP,BUNDLE,BUILD,BRANCH,BASE,TESTER_HASH,IPA_BYTES,digest,validateContext,decryptEnvelope,recoverArtifact,readEncryptedArtifact,
 validateArtifact,normalizeTester,validateAudience,selectBuild,requireNewBuild,validateBuild,validateRequest,createClient,createTransport,executeDelivery} from './deliver-staging-341.mjs';
import {makeToken,resolvePrivateKey} from './staging-apple-api-auth.mjs';
const ID='30000000-0000-4000-8000-000000000341',OLD='30000000-0000-4000-8000-000000000338';
const audienceFixture=()=>({app:{type:'apps',id:APP,attributes:{bundleId:BUNDLE,name:'SOLAPATH Staging'}},
 groups:[{type:'betaGroups',id:GROUP,attributes:{name:'SOLAPATH Staging - Owner',isInternalGroup:true,hasAccessToAllBuilds:false,publicLinkEnabled:null}}],
 testers:[{type:'betaTesters',idSha256:TESTER_HASH}]});
const buildFixture=()=>({build:{type:'builds',id:ID,attributes:{version:'341',processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}},
 app:{type:'apps',id:APP,attributes:{bundleId:BUNDLE}},version:{type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}},
 individual:[],beta:{type:'buildBetaDetails',attributes:{externalBuildState:'NOT_APPLICABLE',internalBuildState:'READY_FOR_BETA_TESTING'}}});
function flow(options={}){
 const state={uploads:0,posts:[],receipts:[],artifact:0,verified:0,audienceReads:0,waits:0};
 const old={type:'builds',id:OLD,attributes:{version:'338'}};
 const send=async(method,path,body)=>{
  const f=buildFixture();options.change?.(f,state);
  if(method==='POST'){state.posts.push({path,body});return null;}
  if(path===`/v1/builds?filter[app]=${APP}&limit=200`)return{data:[old,...(state.uploads||options.existing?[f.build]:[])]};
  if(path===`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`)return{data:[{type:'builds',id:OLD},...(state.posts.length?[{type:'builds',id:ID}]:[])]};
  const map={'':f.build,'/app':f.app,'/preReleaseVersion':f.version,'/individualTesters?limit=200':f.individual,'/buildBetaDetail':f.beta};
  if(state.posts.length)f.beta.attributes.internalBuildState='IN_BETA_TESTING';
  const key=path.slice(('/v1/builds/'+ID).length);assert.ok(path.startsWith('/v1/builds/'+ID)&&Object.hasOwn(map,key),path);
  return{data:map[key]};
 };
 const dependencies={artifact:async()=>{state.artifact++;if(options.badArtifact)throw Error('artifact_hash_mismatch');},
  verifyPackage:async()=>{state.verified++;if(options.badPackage)throw Error('package_failed');},
  upload:async()=>{state.uploads++;if(options.uploadFailure)throw Error('upload_uncertain');},
  wait:async()=>{state.waits++;},saveReceipt:(name,value)=>state.receipts.push({name,value}),
  readAudience:async()=>{state.audienceReads++;const f=audienceFixture();options.audienceChange?.(f,state);return validateAudience(f);}};
 return{state,run:()=>executeDelivery(createClient(send),dependencies)};
}
test('only exact reviewed control checkout, branch and staging app can run',()=>{
 const c='a'.repeat(40),root='/synthetic/checkout',env={CM_BRANCH:BRANCH,CM_COMMIT:c,SOLAPATH_DELIVERY_REVIEWED_COMMIT:c,CM_BUILD_DIR:root,SOLAPATH_STAGING_APPLE_ID:APP};
 validateContext(env,c,BASE,root);
 for(const k of Object.keys(env))assert.throws(()=>validateContext({...env,[k]:'wrong'},c,BASE,root));
 for(const extra of [{CM_TAG:'tag'},{CM_PULL_REQUEST_NUMBER:'1'}])assert.throws(()=>validateContext({...env,...extra},c,BASE,root));
 assert.throws(()=>validateContext(env,c,'b'.repeat(40),root));
});
test('encrypted transfer authenticates payload, nonce, tag, key and context',()=>{
 const key=randomBytes(32),iv=randomBytes(12),aad=Buffer.from('synthetic delivery'),plain=Buffer.from('synthetic IPA');
 const c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad);
 const data=Buffer.concat([c.update(plain),c.final()]),envelope=Buffer.concat([iv,c.getAuthTag(),data]);
 assert.deepEqual(decryptEnvelope(key.toString('base64'),envelope,aad),plain);
 for(const offset of [0,12,28]){const bad=Buffer.from(envelope);bad[offset]^=1;assert.throws(()=>decryptEnvelope(key.toString('base64'),bad,aad));}
 assert.throws(()=>decryptEnvelope(randomBytes(32).toString('base64'),envelope,aad));
 assert.throws(()=>decryptEnvelope(key.toString('base64'),envelope,Buffer.from('wrong context')));
 assert.throws(()=>decryptEnvelope('invalid',envelope,aad),/wrong_transfer_key/);
});
test('default envelope context matches the actual signed receipt and rejects stale source or build',()=>{
 const receipt=JSON.parse(readFileSync('tests/subscriptions/evidence/SERMON-SCREEN-SIGNED-BUILD341-RECEIPT-2026-12-14.json'));
 const key=randomBytes(32),plain=Buffer.from('synthetic package boundary');
 const seal=(build,source)=>{
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(`SOLAPATH Staging Build ${build}; source ${source}`));
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),encrypted]);
 };
 try{
  assert.deepEqual(decryptEnvelope(key.toString('base64'),seal(receipt.buildNumber,receipt.sourceCommit)),plain);
  assert.throws(()=>decryptEnvelope(key.toString('base64'),seal(receipt.buildNumber-1,receipt.sourceCommit)));
  assert.throws(()=>decryptEnvelope(key.toString('base64'),seal(receipt.buildNumber,'78e5f34fe93a9b786803ef415612c5a8010e983f')));
 }finally{key.fill(0);}
});
test('transfer only accepts the pinned encrypted IPA and private key binding',()=>{
 const envelope=readEncryptedArtifact();
 for(const key of [undefined,'',randomBytes(32).toString('base64')])assert.throws(()=>recoverArtifact(key,envelope),/wrong_transfer_key/);
 assert.throws(()=>recoverArtifact(undefined,Buffer.alloc(1)),/wrong_encrypted_artifact/);
 const changed=Buffer.from(envelope);changed[28]^=1;assert.throws(()=>recoverArtifact(undefined,changed),/wrong_encrypted_artifact/);
});
test('changed signed receipt or IPA bytes are rejected before upload',()=>{
 const raw=readFileSync('tests/subscriptions/evidence/SERMON-SCREEN-SIGNED-BUILD341-RECEIPT-2026-12-14.json');
 assert.throws(()=>validateArtifact(raw,Buffer.alloc(IPA_BYTES)),/artifact_hash_mismatch/);
 assert.throws(()=>validateArtifact(Buffer.from('{}'),Buffer.alloc(1)),/artifact_hash_mismatch/);
});
test('audience accepts only the existing internal owner group and pinned tester',()=>{
 const r=validateAudience(audienceFixture());assert.equal(r.testerCount,1);assert.equal(r.automaticDistribution,false);
 for(const change of [f=>{f.app.id='1';},f=>{f.app.attributes.bundleId='production';},f=>{f.groups=[];},
  f=>{f.groups.push(f.groups[0]);},f=>{f.groups[0].id=ID;},f=>{f.groups[0].attributes.hasAccessToAllBuilds=true;},
  f=>{f.groups[0].attributes.isInternalGroup=false;},f=>{f.groups[0].attributes.publicLinkEnabled=true;},
  f=>{f.testers=[];},f=>{f.testers.push(f.testers[0]);},f=>{f.testers[0].idSha256='wrong';}]){
  const f=audienceFixture();change(f);assert.throws(()=>validateAudience(f));
 }
});
test('tester normalization retains only a cryptographic identity binding',()=>{
 assert.deepEqual(normalizeTester({type:'betaTesters',id:ID,email:'not-retained@example.invalid'}),{type:'betaTesters',idSha256:digest(ID)});
 for(const v of [{type:'users',id:ID},{type:'betaTesters',id:'bad'},null])assert.throws(()=>normalizeTester(v));
});
test('local build selection handles other builds and refuses existing or newer targets',()=>{
 const old={type:'builds',id:OLD,attributes:{version:'338'}},b=buildFixture().build;
 assert.equal(selectBuild([old]),null);assert.equal(selectBuild([old,b]),b);requireNewBuild([old]);
 assert.throws(()=>requireNewBuild([b]),/build_already_exists/);
 assert.throws(()=>selectBuild([b,b]),/ambiguous/);
 assert.throws(()=>requireNewBuild([{...old,attributes:{version:String(BUILD+1)}}]),/not_fresh/);
});
test('processed target requires correct app, version, internal audience and no individual testers',()=>{
 validateBuild(buildFixture());
 for(const change of [f=>{f.build.attributes.version='338';},f=>{f.build.attributes.processingState='PROCESSING';},
  f=>{f.build.attributes.expired=true;},f=>{f.build.attributes.buildAudienceType='APP_STORE_ELIGIBLE';},
  f=>{f.build.attributes.usesNonExemptEncryption=true;},f=>{f.app.id='1';},f=>{f.version.attributes.version='1.0';},
  f=>{f.version.attributes.platform='MAC_OS';},f=>{f.individual=[{}];},f=>{f.beta.attributes.externalBuildState='READY_FOR_BETA_TESTING';}]){
  const f=buildFixture();change(f);assert.throws(()=>validateBuild(f));
 }
});
test('only the exact owner build relationship mutation and scoped reads are permitted',()=>{
 const path=`/v1/betaGroups/${GROUP}/relationships/builds`,body={data:[{type:'builds',id:ID}]};
 validateRequest('POST',path,body,ID);validateRequest('GET',`/v1/apps/${APP}`,undefined);
 validateRequest('GET',`/v1/builds/${ID}/app`,undefined,ID);
 for(const method of ['DELETE','PATCH','PUT'])assert.throws(()=>validateRequest(method,path,body,ID));
 for(const p of [path+'/betaTesters',path.replace(GROUP,ID),'/v1/apps/1'])assert.throws(()=>validateRequest('POST',p,body,ID));
 assert.throws(()=>validateRequest('POST',path,{data:[...body.data,...body.data]},ID));
 assert.throws(()=>validateRequest('POST',path,{data:[{type:'builds',id:OLD}]},ID));
 assert.throws(()=>validateRequest('GET',`/v1/builds/${OLD}`,undefined,ID));
 assert.throws(()=>validateRequest('GET','https://example.com',undefined));
});
test('pagination stops inventory and denied requests never reach the network boundary',async()=>{
 let calls=0;const c=createClient(async()=>{calls++;return{data:[],links:{next:'next'}};});
 await assert.rejects(()=>c.list(`/v1/apps/${APP}/betaGroups?limit=200`),/paginated/);assert.equal(calls,1);
 await assert.rejects(()=>c.request('DELETE','/v1/apps/'+APP),/unapproved_mutation/);assert.equal(calls,1);
});
test('delivery uploads once, assigns only the accepted target, and preserves prior builds',async()=>{
 const f=flow(),result=await f.run();assert.equal(result.status,'OWNER_ONLY_TESTFLIGHT_DELIVERED');
 assert.equal(f.state.uploads,1);assert.equal(f.state.artifact,1);assert.equal(f.state.verified,1);
 assert.deepEqual(f.state.posts,[{path:`/v1/betaGroups/${GROUP}/relationships/builds`,body:{data:[{type:'builds',id:ID}]}}]);
 assert.equal(result.buildId,ID);assert.equal(result.buildNumber,BUILD);assert.equal(result.newSignedBuilds,0);assert.equal(result.releaseReady,false);
});
test('already accepted build prevents a duplicate upload',async()=>{
 const f=flow({existing:true});await assert.rejects(f.run,/build_already_exists/);assert.equal(f.state.uploads,0);assert.equal(f.state.artifact,0);
});
test('owner audience drift before upload fails closed',async()=>{
 const f=flow({audienceChange:(a,s)=>{if(s.audienceReads===2)a.testers=[];}});
 await assert.rejects(f.run,/owner_tester_changed/);assert.equal(f.state.uploads,0);assert.equal(f.state.posts.length,0);
});
test('artifact or native signature failure prevents upload',async()=>{
 for(const options of [{badArtifact:true},{badPackage:true}]){
  const f=flow(options);await assert.rejects(f.run);assert.equal(f.state.uploads,0);assert.equal(f.state.posts.length,0);
 }
});
test('uncertain upload response is never retried or followed by owner assignment',async()=>{
 const f=flow({uploadFailure:true});await assert.rejects(f.run,/upload_uncertain/);assert.equal(f.state.uploads,1);assert.equal(f.state.posts.length,0);
 assert.equal(f.state.receipts.at(-1).value.status,'UPLOAD_STARTED');
});
test('invalid Apple processing prevents assignment without uploading again',async()=>{
 const f=flow({change:(b,s)=>{if(s.uploads)b.build.attributes.processingState='INVALID';}});
 await assert.rejects(f.run,/apple_processing_failed/);assert.equal(f.state.uploads,1);assert.equal(f.state.posts.length,0);
});
test('processing waits are read-only and do not repeat upload',async()=>{
 const f=flow({change:(b,s)=>{if(s.uploads&&s.waits===0)b.build.attributes.processingState='PROCESSING';}});
 await f.run();assert.equal(f.state.waits,1);assert.equal(f.state.uploads,1);assert.equal(f.state.posts.length,1);
});
test('external audience or added individual tester prevents owner assignment',async()=>{
 for(const change of [b=>{b.build.attributes.buildAudienceType='APP_STORE_ELIGIBLE';},b=>{b.individual=[{}];}]){
  const f=flow({change});await assert.rejects(f.run);assert.equal(f.state.uploads,1);assert.equal(f.state.posts.length,0);
 }
});
test('changed owner identity after assignment cannot produce a delivery pass',async()=>{
 const f=flow({audienceChange:(a,s)=>{if(s.posts.length)a.testers=[];}});
 await assert.rejects(f.run,/owner_tester_changed/);assert.equal(f.state.uploads,1);assert.equal(f.state.posts.length,1);
 assert.ok(!f.state.receipts.some(r=>r.name==='delivery'));
});
test('temporary workflows contain no compilation, signing setup, automatic trigger or broad publishing',()=>{
 const yaml=readFileSync('codemagic.yaml','utf8'),temporary=yaml.slice(yaml.indexOf('solapath-staging-341-owner-delivery:'));
 assert.ok(temporary.includes('node scripts/deliver-staging-341.mjs --prepare'));
 assert.ok(temporary.includes('node scripts/deliver-staging-341.mjs --deliver'));
 assert.ok(!/ios_signing:|publishing:|triggering:|xcode-project|npm ci|build-ipa|submit_to_/.test(temporary));
 assert.ok(temporary.includes('out/staging-341-delivery/*.json'));
 assert.ok(!temporary.includes('out/staging-341-delivery/*.ipa'));
});
test('Apple credential resolution and token signing use synthetic local credentials',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const pem=privateKey.export({type:'pkcs8',format:'pem'});
 const env={APP_STORE_CONNECT_PRIVATE_KEY:pem,APP_STORE_CONNECT_KEY_IDENTIFIER:'A123456789',APP_STORE_CONNECT_ISSUER_ID:ID};
 const token=makeToken(env,1000),[h,p,s]=token.split('.');assert.ok(verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(s,'base64url')));
 assert.equal(JSON.parse(Buffer.from(p,'base64url')).exp,1240);
 assert.equal(resolvePrivateKey({APP_STORE_CONNECT_PRIVATE_KEY:'@env:TEST_KEY',TEST_KEY:pem}),pem);
 assert.equal(resolvePrivateKey({APP_STORE_CONNECT_PRIVATE_KEY:'@file:/synthetic/key'},path=>{assert.equal(path,'/synthetic/key');return pem;}),pem);
});

const reply=(status,value={data:[]})=>({ok:status>=200&&status<300,status,text:async()=>JSON.stringify(value)});
test('temporary Apple read failures retry within a fixed limit without changing the request',async()=>{
 let calls=0;const waits=[];
 const transport=createTransport({token:()=> 'synthetic-token',wait:async ms=>waits.push(ms),fetcher:async(url,options)=>{
  assert.equal(url,`https://api.appstoreconnect.apple.com/v1/apps/${APP}`);
  assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.body,undefined);
  assert.equal(options.headers.Authorization,'Bearer synthetic-token');
  return reply([503,429,200][calls++],{data:{id:APP}});
 }});
 assert.deepEqual(await transport('GET',`/v1/apps/${APP}`),{data:{id:APP}});
 assert.equal(calls,3);assert.deepEqual(waits,[1000,2000]);
});
test('Apple read transport failures retry but persistent failures stop after three attempts',async()=>{
 for(const persistent of [false,true]){
  let calls=0,waits=0;
  const transport=createTransport({token:()=> 'synthetic-token',wait:async()=>{waits++;},fetcher:async()=>{
   calls++;if(persistent||calls<3)throw new TypeError('synthetic transport failure');return reply(200);
  }});
  if(persistent)await assert.rejects(()=>transport('GET',`/v1/apps/${APP}`),/apple_transport_failed/);
  else assert.deepEqual(await transport('GET',`/v1/apps/${APP}`),{data:[]});
  assert.equal(calls,3);assert.equal(waits,2);
 }
});
test('Apple authorization and response validation failures do not retry',async()=>{
 for(const response of [reply(401),reply(403),{...reply(200),text:async()=> 'not JSON'},
  {...reply(200),text:async()=> 'x'.repeat(2*1024*1024)}]){
  let calls=0;const transport=createTransport({token:()=> 'synthetic-token',wait:async()=>assert.fail('unexpected retry'),fetcher:async()=>{calls++;return response;}});
  await assert.rejects(()=>transport('GET',`/v1/apps/${APP}`));assert.equal(calls,1);
 }
 let calls=0;const transport=createTransport({token:()=>{throw Error('invalid_credentials');},fetcher:async()=>{calls++;}});
 await assert.rejects(()=>transport('GET',`/v1/apps/${APP}`),/invalid_credentials/);assert.equal(calls,0);
});
test('uncertain Apple mutations are never retried by the transport',async()=>{
 for(const networkFailure of [false,true]){
  let calls=0;const transport=createTransport({token:()=> 'synthetic-token',wait:async()=>assert.fail('unexpected retry'),fetcher:async()=>{
   calls++;if(networkFailure)throw new TypeError('synthetic transport failure');return reply(503);
  }});
  await assert.rejects(()=>transport('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:ID}]}));
  assert.equal(calls,1);
 }
});

