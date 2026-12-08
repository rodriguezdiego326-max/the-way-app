import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
const source=readFileSync(new URL('./feature-access-policy.ts',import.meta.url),'utf8');
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});
const {evaluateFeatureAccess:evaluate}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const base={authenticated:true,resourceAuthorized:true,paidPlan:'free',appOwner:false,complimentarySubscription:false,complimentaryTranslation:false,churchTranslationAuthorized:false};
const access=(feature,patch={})=>evaluate(feature,{...base,...patch});
const free=['bible_reading','personal_prayer','manual_sermon_notes','church_participation','read_existing_data','export_own_data','delete_own_data'];
const plus=['personalized_discipleship','ask_solapath_advanced','advanced_study','reach_advanced'];
const family=['family_shared_discipleship','family_catechism','family_child_profiles'];
const denied=reason=>({allowed:false,reason});
test('free membership preserves the foundational features advertised in the current preview',()=>{
 for(const f of free)assert.deepEqual(access(f),{allowed:true,basis:'free'});
});
test('free membership does not unlock advanced paid capabilities',()=>{
 for(const f of plus)assert.deepEqual(access(f),denied('personal_plus_required'));
 for(const f of family)assert.deepEqual(access(f),denied('family_required'));
});
test('personal plus unlocks advanced individual but not shared family features',()=>{
 for(const f of plus)assert.deepEqual(access(f,{paidPlan:'personal_plus'}),{allowed:true,basis:'paid'});
 for(const f of family)assert.deepEqual(access(f,{paidPlan:'personal_plus'}),denied('family_required'));
});
test('family purchaser inherits personal plus and family capabilities',()=>{
 for(const f of [...plus,...family])assert.deepEqual(access(f,{paidPlan:'family'}),{allowed:true,basis:'paid'});
});
test('subscription expiry or billing outage never removes authorized existing data access',()=>{
 for(const paidPlan of ['free',null]){
  for(const f of free)assert.equal(access(f,{paidPlan}).allowed,true);
  for(const f of [...plus,...family])assert.equal(access(f,{paidPlan}).allowed,false);
 }
});
test('complimentary personal subscription grant remains separate from family seats',()=>{
 for(const f of plus)assert.deepEqual(access(f,{complimentarySubscription:true,paidPlan:null}),{allowed:true,basis:'complimentary'});
 for(const f of family)assert.deepEqual(access(f,{complimentarySubscription:true}),denied('family_required'));
});
test('translation is not included by either paid plan or generic complimentary subscription',()=>{
 for(const paidPlan of ['personal_plus','family']){
  for(const feature of ['live_translation_personal','live_translation_church'])
   assert.deepEqual(access(feature,{paidPlan,complimentarySubscription:true}),denied('translation_access_required'));
 }
});
test('personal translation and church translation authorizations cannot substitute for one another',()=>{
 assert.deepEqual(access('live_translation_personal',{complimentaryTranslation:true}),{allowed:true,basis:'complimentary'});
 assert.deepEqual(access('live_translation_church',{complimentaryTranslation:true}),denied('translation_access_required'));
 assert.deepEqual(access('live_translation_church',{churchTranslationAuthorized:true}),{allowed:true,basis:'church'});
 assert.deepEqual(access('live_translation_personal',{churchTranslationAuthorized:true}),denied('translation_access_required'));
 assert.deepEqual(access('ask_solapath_advanced',{churchTranslationAuthorized:true}),denied('personal_plus_required'));
});
test('app owner retains full complimentary access, subject to resource authorization',()=>{
 for(const f of [...plus,...family,'live_translation_personal','live_translation_church'])assert.deepEqual(access(f,{appOwner:true}),{allowed:true,basis:'owner'});
 for(const f of [...free,...plus,...family,'live_translation_personal','live_translation_church'])
  assert.deepEqual(access(f,{appOwner:true,paidPlan:'family',resourceAuthorized:false}),denied('resource_forbidden'));
});
test('anonymous, wrong resource, unknown features and malformed entitlement values fail safely',()=>{
 for(const f of [...free,...plus,...family]){
  assert.deepEqual(access(f,{authenticated:false,appOwner:true}),denied('sign_in_required'));
  assert.deepEqual(access(f,{resourceAuthorized:false,paidPlan:'family'}),denied('resource_forbidden'));
 }
 for(const f of ['constructor','__proto__','unknown',null])assert.deepEqual(access(f,{appOwner:true}),denied('unknown_feature'));
 for(const paidPlan of [null,'sandbox','expired','unknown',undefined])assert.deepEqual(access('advanced_study',{paidPlan}),denied('access_unavailable'));
 assert.deepEqual(access('advanced_study',{complimentarySubscription:'true',appOwner:1}),denied('personal_plus_required'));
});
