import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const compile=name=>ts.transpileModule(readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const owner='00000000-0000-4000-8000-000000000001',job='00000000-0000-4000-8000-000000000002';
function fixture(switchAfterList=false){
 const values=new Map();const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let account=owner,files=['part-0.m4a'],removes=0;
 const modules={};for(const name of ['transcriptionCleanupQueue','transcriptionTempCleanup']){const exports={};vm.runInNewContext(compile(name),{exports,Map,Set,Error,JSON,Promise});modules['@/lib/'+name]=exports;}
 const supabase={auth:{getSession:async()=>({data:{session:{user:{id:account}}}})},storage:{from:()=>({list:async()=>{if(switchAfterList)account='peer';return{data:files.map(name=>({name})),error:null};},remove:async()=>{removes++;files=[];return{error:null};}})}};
 const exports={};vm.runInNewContext(compile('transcriptionCleanupRetry'),{exports,localStorage,require:name=>name==='@/lib/supabase'?{supabase}:modules[name],Error});
 return{api:exports,values,removes:()=>removes};
}
test('storage adapter rechecks owner between listing and removal',async()=>{const f=fixture(true);f.api.queueTerminalAudioCleanup(owner,job);await assert.rejects(f.api.retryTerminalAudioCleanup(owner),/account changed/);assert.equal(f.removes(),0);assert.equal(f.values.size,1);});
test('storage adapter clears intent only after owner-scoped deletion and empty confirmation',async()=>{const f=fixture();f.api.queueTerminalAudioCleanup(owner,job);await f.api.retryTerminalAudioCleanup(owner);assert.equal(f.removes(),1);assert.equal(f.values.size,0);});
