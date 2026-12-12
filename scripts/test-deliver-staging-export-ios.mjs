import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import yaml from 'js-yaml';
import {APP,GROUP,GROUP_NAME,BUILD,validateContext,validateAudience,validateReceipt,validateBuild,validateRequest,makeToken} from './deliver-staging-export-ios.mjs';
import {BUNDLE,QUALIFIED_SOURCE,BRANCH,digest} from './build-staging-export-ios.mjs';
import {resolvePrivateKey} from './staging-apple-api-auth.mjs';
const id='11111111-2222-3333-4444-555555555555';
const app={type:'apps',id:APP,attributes:{name:'SOLAPATH Staging',bundleId:BUNDLE}};
const group={type:'betaGroups',id:GROUP,attributes:{name:GROUP_NAME,isInternalGroup:true,hasAccessToAllBuilds:false,publicLinkEnabled:false}};
const testers=[{type:'betaTesters',id}];
const commit='a'.repeat(40);
test('audience rejects other apps, groups, expanded access, and extra testers',()=>{
 assert.equal(validateAudience(app,[group],testers).testerCount,1);
 for(const bad of [{...app,id:'123'}, {...app,attributes:{...app.attributes,bundleId:'com.rfgforge.solapath'}}])
  assert.throws(()=>validateAudience(bad,[group],testers));
 for(const change of [{id}, {attributes:{...group.attributes,name:'Other'}},
  {attributes:{...group.attributes,isInternalGroup:false}}, {attributes:{...group.attributes,hasAccessToAllBuilds:true}},
  {attributes:{...group.attributes,publicLinkEnabled:true}}])assert.throws(()=>validateAudience(app,[{...group,...change}],testers));
 for(const groups of [[],[group,group]])assert.throws(()=>validateAudience(app,groups,testers));
 for(const people of [[],[...testers,...testers]])assert.throws(()=>validateAudience(app,[group],people));
 assert.notEqual(validateAudience(app,[group],testers).testerIdSha256,
  validateAudience(app,[group],[{...testers[0],id:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'}]).testerIdSha256);
});
test('delivery context binds the reviewed checkout, staging identity, parent and one build counter',()=>{
 const root='/tmp/checkout',parent='0834c1c275b34b8b5ee6fe177e4fe5c7660fb63b';
 const env={CM_BRANCH:BRANCH,CM_COMMIT:commit,SOLAPATH_EXPORT_REVIEWED_COMMIT:commit,CM_BUILD_DIR:root,
  BUNDLE_ID:BUNDLE,SOLAPATH_STAGING_PROJECT:'axlfbhiedcrefyffmfvs',EXPECTED_MARKETING_VERSION:'0.3.1',
  SOLAPATH_STAGING_APPLE_ID:APP,CM_ENV:'/tmp/env',PROJECT_BUILD_NUMBER:String(BUILD)};
 validateContext(env,commit,root,parent);
 for(const key of Object.keys(env))assert.throws(()=>validateContext({...env,[key]:'wrong'},commit,root,parent));
 assert.throws(()=>validateContext(env,commit,root,'b'.repeat(40)));
 assert.throws(()=>validateContext({...env,PROJECT_BUILD_NUMBER:String(BUILD+1)},commit,root,parent));
});
test('only the verified IPA from the reviewed source is eligible for upload',()=>{
 const bytes=Buffer.from('signed fixture');
 const receipt={status:'SIGNED_INTERNAL_IPA_VERIFIED_NOT_UPLOADED',sourceCommit:commit,qualifiedExportSource:QUALIFIED_SOURCE,
  bundleId:BUNDLE,buildNumber:BUILD,keyAcceptanceVerified:true,nativeCompileVerified:true,signedIpaVerified:true,
  deviceQualified:false,releaseReady:false,ipaSha256:digest(bytes)};
 validateReceipt(receipt,bytes,commit);
 for(const key of Object.keys(receipt))assert.throws(()=>validateReceipt({...receipt,[key]:'changed'},bytes,commit));
 assert.throws(()=>validateReceipt(receipt,Buffer.from('different bytes'),commit));
});
test('Apple build must be processed, internal-only, and mapped to staging iOS 0.3.1',()=>{
 const build={type:'builds',id,attributes:{version:String(BUILD),processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}};
 const version={type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}};
 validateBuild(build,app,version);
 for(const key of Object.keys(build.attributes))assert.throws(()=>validateBuild({...build,attributes:{...build.attributes,[key]:'bad'}},app,version));
 assert.throws(()=>validateBuild(build,{...app,id:'123'},version));
 assert.throws(()=>validateBuild(build,app,{...version,attributes:{version:'0.3.1',platform:'MAC_OS'}}));
});
test('the only API mutation assigns the exact build to the existing owner group',()=>{
 const path=`/v1/betaGroups/${GROUP}/relationships/builds`,body={data:[{type:'builds',id}]};
 validateRequest('POST',path,body,id);
 for(const method of ['DELETE','PATCH','PUT'])assert.throws(()=>validateRequest(method,path,body,id));
 assert.throws(()=>validateRequest('POST',path.replace(GROUP,id),body,id));
 assert.throws(()=>validateRequest('POST',path,{data:[...body.data,...body.data]},id));
 assert.throws(()=>validateRequest('POST',path,{data:[{type:'betaTesters',id}]},id));
 assert.throws(()=>validateRequest('GET','https://elsewhere.example/v1/apps'));
});
test('Apple JWT uses a short-lived verifiable ES256 signature',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const token=makeToken({APP_STORE_CONNECT_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'}),
  APP_STORE_CONNECT_ISSUER_ID:id,APP_STORE_CONNECT_KEY_IDENTIFIER:'ABCDEFGHIJ'},1700000000);
 const [header,payload,signature]=token.split('.');
 assert.deepEqual(JSON.parse(Buffer.from(header,'base64url')),{alg:'ES256',kid:'ABCDEFGHIJ',typ:'JWT'});
 assert.deepEqual(JSON.parse(Buffer.from(payload,'base64url')),{iss:id,iat:1699999995,exp:1700000240,aud:'appstoreconnect-v1'});
 assert.ok(verify('sha256',Buffer.from(header+'.'+payload),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')));
});
test('temporary workflow preserves export-only workflow and orders guards before upload',()=>{
 const all=yaml.load(readFileSync('codemagic.yaml','utf8')).workflows;
 const w=all['solapath-ios-staging-export-owner-296'];assert.equal(w.triggering,undefined);assert.equal(w.publishing,undefined);
 assert.deepEqual(w.environment.groups,['solapath_staging_ios_client']);
 assert.equal(w.environment.ios_signing.bundle_identifier,BUNDLE);
 const scripts=w.scripts.map(x=>x.script).join('\n');
 assert.ok(scripts.indexOf('--preflight')<scripts.indexOf('--prepare-ci'));
 assert.ok(scripts.indexOf('verify-staging-export-ios.py --verify')<scripts.indexOf('--deliver'));
 assert.equal(all['solapath-ios-staging-export'].publishing,undefined);
 assert.ok(!all['solapath-ios-staging-export'].scripts.some(x=>x.script.includes('deliver-staging-export-ios')));
});
test('credential resolution supports Codemagic references and its named AuthKey fallback without exposing values',()=>{
 const pem='synthetic-key',env={APP_STORE_CONNECT_KEY_IDENTIFIER:'ABCDEFGHIJ'};
 assert.equal(resolvePrivateKey({...env,APP_STORE_CONNECT_PRIVATE_KEY:pem}),pem);
 assert.equal(resolvePrivateKey({...env,APP_STORE_CONNECT_PRIVATE_KEY:'@env:TEST_KEY',TEST_KEY:pem}),pem);
 assert.equal(resolvePrivateKey({...env,APP_STORE_CONNECT_PRIVATE_KEY:'@file:/tmp/key'},path=>{assert.equal(path,'/tmp/key');return pem;}),pem);
 const paths=[];
 assert.equal(resolvePrivateKey(env,path=>{paths.push(path);if(path==='/tmp/ci/.appstoreconnect/private_keys/AuthKey_ABCDEFGHIJ.p8')return pem;throw Object.assign(new Error(),{code:'ENOENT'});},'/tmp/ci'),pem);
 assert.equal(paths.length,4);
 assert.throws(()=>resolvePrivateKey(env,()=>{throw Object.assign(new Error(),{code:'ENOENT'});},'/tmp/ci'),/apple_key_unavailable/);
});
test('preflight receipts stay outside the clean source and packaged native asset trees',()=>{
 const paths=['out/staging-owner-delivery/preflight.json','out/staging-owner-inspection/inspection.json'];
 assert.deepEqual(execFileSync('git',['check-ignore','--',...paths],{encoding:'utf8'}).trim().split('\n'),paths);
 assert.ok(readFileSync('scripts/deliver-staging-export-ios.mjs','utf8').includes("const OUT='out/staging-owner-delivery'"));
 assert.ok(readFileSync('scripts/inspect-staging-owner.mjs','utf8').includes("writeFileSync('out/staging-owner-inspection/inspection.json'"));
 assert.ok(paths.every(path=>!path.startsWith('out/staging-export/')&&!path.startsWith('ios/')));
});
