import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APP,GROUP,BUILD_ID,BUNDLE,validateInventory,validateMutation,validateContext} from './complete-staging-owner-296.mjs';
// Tester identity remains private; import the existing sanitized hash through a
// deterministic rejected fixture when testing every other field individually.
const fixture=()=>({app:{type:'apps',id:APP,attributes:{bundleId:BUNDLE}},
 groups:[{type:'betaGroups',id:GROUP,attributes:{name:'SOLAPATH Staging - Owner',isInternalGroup:true,hasAccessToAllBuilds:false,publicLinkEnabled:false}}],
 testers:[],build:{type:'builds',id:BUILD_ID,attributes:{version:'296',processingState:'VALID',expired:false,buildAudienceType:'INTERNAL_ONLY',usesNonExemptEncryption:false}},
 buildApp:{type:'apps',id:APP,attributes:{bundleId:BUNDLE}},version:{type:'preReleaseVersions',attributes:{version:'0.3.1',platform:'IOS'}},individual:[]});
test('context allows only the reviewed completion source and staging application',()=>{
 const c='a'.repeat(40),parent='026d616ec88f6fd6840d6103bedb648af78c8cf3';
 const env={CM_BRANCH:'codex/staging-export-native-v3',CM_COMMIT:c,SOLAPATH_OWNER_REVIEWED_COMMIT:c,SOLAPATH_STAGING_APPLE_ID:APP};
 validateContext(env,c,parent);
 for(const key of Object.keys(env))assert.throws(()=>validateContext({...env,[key]:'wrong'},c,parent));
 assert.throws(()=>validateContext({...env,CM_PULL_REQUEST_NUMBER:'1'},c,parent));
});
test('unexpected application or group membership fails before assignment',()=>{
 const f=fixture();assert.throws(()=>validateInventory(f),/owner_tester_changed/);
 for(const change of [f=>{f.app.id='1';},f=>{f.groups=[];},f=>{f.groups.push(f.groups[0]);},
  f=>{f.groups[0].attributes.isInternalGroup=false;},f=>{f.groups[0].attributes.publicLinkEnabled=true;},
  f=>{f.groups[0].attributes.hasAccessToAllBuilds=true;}]){
  const value=fixture();change(value);assert.throws(()=>validateInventory(value),error=>error.message!=='owner_tester_changed');
 }
});
test('a single immutable Apple build is the only permitted mutation',()=>{
 const path=`/v1/betaGroups/${GROUP}/relationships/builds`,body={data:[{type:'builds',id:BUILD_ID}]};
 validateMutation('POST',path,body);
 for(const method of ['DELETE','PATCH','PUT'])assert.throws(()=>validateMutation(method,path,body));
 assert.throws(()=>validateMutation('POST',path.replace(GROUP,BUILD_ID),body));
 assert.throws(()=>validateMutation('POST',path,{data:[{type:'builds',id:GROUP}]}));
 assert.throws(()=>validateMutation('POST',path,{data:[...body.data,...body.data]}));
});
test('wrong binary, processing state, app, version and individual access all stop completion',()=>{
 for(const change of [f=>{f.build.id=GROUP;},f=>{f.build.attributes.version='295';},
  f=>{f.build.attributes.processingState='PROCESSING';},f=>{f.build.attributes.expired=true;},
  f=>{f.build.attributes.buildAudienceType='APP_STORE_ELIGIBLE';},f=>{f.build.attributes.usesNonExemptEncryption=true;},
  f=>{f.buildApp.id='123';},f=>{f.version.attributes.version='1.0';},
  f=>{f.version.attributes.platform='MAC_OS';},f=>{f.individual=[{id:'unexpected'}];}]){
  const value=fixture();change(value);assert.throws(()=>validateInventory(value),error=>error.message!=='owner_tester_changed');
 }
});
test('completion contains no upload, signing, build or test-account command',()=>{
 const source=readFileSync('scripts/complete-staging-owner-296.mjs','utf8');
 assert.ok(!/app-store-connect|xcode-project|signInWithPassword|supabase\.co|execFileSync\('(?!git)/.test(source));
 const yaml=readFileSync('codemagic.yaml','utf8');
 const workflow=yaml.split('  solapath-staging-296-owner-completion:')[1].split('\n  solapath-ios-staging-export:')[0];
 assert.ok(workflow.includes('node scripts/complete-staging-owner-296.mjs'));
 assert.ok(!/publishing:|triggering:|ios_signing:|npm ci/.test(workflow));
});
