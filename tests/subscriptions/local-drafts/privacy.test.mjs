import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync('src/lib/productionEngine.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(){
 const entries=new Map(),exports={};
 const storage={getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v),removeItem:k=>entries.delete(k),key:i=>[...entries.keys()][i]??null,get length(){return entries.size;}};
 vm.runInNewContext(source,{exports,require:name=>{if(['@capacitor/core','@/lib/secureStorage','@/lib/transcriptionCleanupQueue' ,'@/lib/transcriptionRecoveryJournal','@/lib/sermonAccountErasure','./serviceDiagnostics'].includes(name))return {};assert.ok(['@/lib/supabase','@/lib/dataExport'].includes(name),name);return {supabase:{},exportUserData:()=>{throw new Error('outside draft test scope');}};},localStorage:storage,console,Date,Set});
 return {api:exports,entries,storage};
}
const opts={profileId:'account-a'};
const key='theway_draft_account-a_letter';
test('sensitive save never writes content, including short text, and removes older plaintext',()=>{
 for(const text of ['PRIVATE_MARKER','PRIVATE_MARKER'.repeat(20),'']){
  const f=fixture();f.entries.set(key,'old-private-text');let writes=0;f.storage.setItem=()=>{writes++;};
  f.api.saveDraft('letter',text,{...opts,sensitive:true});
  assert.equal(writes,0);assert.equal(f.entries.has(key),false);assert.equal(f.api.loadDraft('letter',opts),null);
 }
});
test('legacy sensitive prefixes are not returned and are removed',()=>{
 const f=fixture();f.entries.set(key,JSON.stringify({content:'PRIVATE_PREFIX',profile_id:'account-a',sensitive:true,saved_at:new Date().toISOString()}));
 assert.equal(f.api.loadDraft('letter',opts),null);assert.equal(f.entries.has(key),false);
});
test('ordinary drafts round-trip within their account and never fall back to global or another account',()=>{
 const f=fixture();f.api.saveDraft('letter','own text',opts);f.api.saveDraft('letter','legacy global');
 assert.equal(f.api.loadDraft('letter',opts),'own text');assert.equal(f.api.loadDraft('letter',{profileId:'account-b'}),null);
 f.api.clearAllUserDrafts('account-a');assert.equal(f.api.loadDraft('letter',opts),null);assert.equal(f.api.loadDraft('letter'),'legacy global');
});
test('invalid shapes, foreign ownership, invalid/future dates and expired envelopes cannot restore content',()=>{
 const valid={content:'OWN',profile_id:'account-a',sensitive:false,saved_at:new Date().toISOString()};
 for(const data of [null,[],{}, {...valid,profile_id:'account-b'}, {...valid,content:{}}, {...valid,sensitive:undefined}, {...valid,saved_at:'bad'}, {...valid,saved_at:new Date(Date.now()+60000).toISOString()}, {...valid,saved_at:new Date(Date.now()-7*86400000).toISOString()}]){
  const f=fixture();f.entries.set(key,JSON.stringify(data));assert.equal(f.api.loadDraft('letter',opts),null);assert.equal(f.entries.has(key),false);
 }
});
test('storage failures never return sensitive legacy content or throw to caller',()=>{
 const f=fixture();f.entries.set(key,JSON.stringify({content:'PRIVATE',profile_id:'account-a',sensitive:true,saved_at:new Date().toISOString()}));
 f.storage.removeItem=()=>{throw new Error('unavailable');};
 assert.equal(f.api.loadDraft('letter',opts),null);assert.doesNotThrow(()=>f.api.saveDraft('letter','PRIVATE',{...opts,sensitive:true}));
 f.storage.getItem=()=>{throw new Error('unavailable');};assert.equal(f.api.loadDraft('letter',opts),null);
 f.storage.setItem=()=>{throw new Error('quota');};assert.doesNotThrow(()=>f.api.saveDraft('letter','ordinary',opts));
});

test('lifecycle sweep expires dormant own drafts and removes sensitive/corrupt entries without touching peers or global keys',()=>{
 const f=fixture(),a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
 const prefix=`theway_draft_${a}_`;
 const value={content:'OWN',profile_id:a,sensitive:false,saved_at:new Date().toISOString()};
 f.entries.set(prefix+'fresh',JSON.stringify(value));
 f.entries.set(prefix+'expired',JSON.stringify({...value,saved_at:new Date(Date.now()-7*86400000).toISOString()}));
 f.entries.set(prefix+'sensitive',JSON.stringify({...value,sensitive:true}));
 f.entries.set(prefix+'corrupt','{');
 f.entries.set(`theway_draft_${b}_letter`,'PEER');f.entries.set('theway_draft_global_letter','GLOBAL');f.entries.set('auth-token','UNRELATED');
 f.api.sweepUserDrafts(a);
 assert.deepEqual([...f.entries.keys()].sort(),[prefix+'fresh',`theway_draft_${b}_letter`,'theway_draft_global_letter','auth-token'].sort());
 const before=[...f.entries];for(const bad of ['', 'global', a+'_', '1000'])f.api.sweepUserDrafts(bad);
 assert.deepEqual([...f.entries],before);
});
