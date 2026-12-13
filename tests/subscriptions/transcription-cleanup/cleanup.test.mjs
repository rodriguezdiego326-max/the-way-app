import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync('src/lib/transcriptionTempCleanup.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exports={};vm.runInNewContext(source,{exports,Set,Error});
const run=exports.removeTemporaryCloudAudio;
const user='00000000-0000-4000-8000-000000000001',job='00000000-0000-4000-8000-000000000002',folder=`${user}/${job}`;
function fixture(count){
 const files=new Set(Array.from({length:count},(_,i)=>`part-${i}.m4a`)),calls=[];
 const store={list:async(path,opts)=>{assert.equal(path,folder);assert.equal(opts.offset,0);assert.equal(opts.limit,100);return{data:[...files].sort().slice(0,100).map(name=>({name})),error:null};},remove:async paths=>{calls.push(paths);for(const path of paths){assert.ok(path.startsWith(folder+'/'));assert.ok(files.delete(path.slice(folder.length+1)));}return{error:null};}};
 return{store,files,calls};
}
test('removes 1005 own parts without offset skips, in batches <=100, then confirms empty',async()=>{
 const f=fixture(1005);await run(f.store,user,job);assert.equal(f.files.size,0);assert.equal(f.calls.length,11);assert.ok(f.calls.every(x=>x.length<=100));
});
test('empty and exact full-page folders finish correctly',async()=>{for(const count of [0,100,200]){const f=fixture(count);await run(f.store,user,job);assert.equal(f.files.size,0);}});
test('invalid scopes never call storage',async()=>{for(const id of ['','../peer','x/y']){const f=fixture(1);await assert.rejects(run(f.store,id,job));await assert.rejects(run(f.store,user,id));assert.equal(f.calls.length,0);}});
test('unsafe names, folders, duplicates and malformed pages cause no delete',async()=>{
 for(const data of [null,[{name:'../peer'}],[{name:'part-0.m4a/other'}],[{name:'other'}],[{name:'part-0.m4a'},{name:'part-0.m4a'}],Array.from({length:101},(_,i)=>({name:`part-${i}.m4a`}))]){
  const f=fixture(2);f.store.list=async()=>({data,error:null});await assert.rejects(run(f.store,user,job));assert.equal(f.calls.length,0);
 }
});
test('listing failure and partial remove failure are surfaced, with retry preserving scope',async()=>{
 const f=fixture(205);const remove=f.store.remove;let first=true;
 f.store.remove=async paths=>{if(first){first=false;await remove(paths.slice(0,20));return{error:{secret:'do not echo'}};}return remove(paths);};
 await assert.rejects(run(f.store,user,job),e=>e.message==='Temporary audio removal failed');
 await run(f.store,user,job);assert.equal(f.files.size,0);
 f.store.list=async()=>({data:null,error:{secret:'do not echo'}});await assert.rejects(run(f.store,user,job),e=>e.message==='Temporary audio listing failed');
});
test('non-progressing successful deletion fails instead of looping',async()=>{const f=fixture(1);let calls=0;f.store.remove=async()=>{calls++;return{error:null};};await assert.rejects(run(f.store,user,job));assert.equal(calls,1);});
test('cleanup bound leaves excess files and reports incomplete work',async()=>{const f=fixture(10001);await assert.rejects(run(f.store,user,job),e=>e.message==='Temporary audio cleanup limit exceeded');assert.equal(f.files.size,1);});
