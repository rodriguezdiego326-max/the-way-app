import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import vm from 'node:vm';
import {clips,actor,origin,cancelId} from './fixtures.mjs';
const here='tests/recorder-ios/cloud/';
const backend=resolve(here+'adapter.mjs');
const bundle=await build({entryPoints:[here+'exercise.mjs'],bundle:true,format:'cjs',write:false,
 tsconfig:'tsconfig.app.json',alias:{'@/lib/supabase':backend,'@/lib/sermonRecordingStore':backend},
 define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),'import.meta.env.VITE_SUPABASE_ANON_KEY':'"fake"'},
 plugins:[{name:'bridge',setup(b){
  b.onResolve({filter:/sermonRecorderNative$/},()=>({path:'bridge',namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const sermonRecorderNative=globalThis.native;'}));
 }}]});
for(const mode of ['success','wrong phrase','missing key','wrong account','failed signout']){
 test('App orchestration with fake transport — '+mode,async()=>{
  const jobs=new Map(),parts=new Map(),slots=new Map(),files=new Set(),cache=new Set(),local=new Map(),calls=[],uploads=[];
  let signedOut=false;
  const native={
   prepareTranscriptionParts({fileName}){cache.add(fileName);return {token:fileName,parts:[{}]};},
   uploadTranscriptionPart({jobId,token}){assert.equal(jobId,token);assert.ok(cache.has(token));uploads.push(jobId);files.add(actor+'/'+jobId);return {success:true};},
   cancelTranscriptionUploads:()=>({settled:true}),
   cleanupTranscriptionParts({token}){cache.delete(token);},
   probe:({token})=>({removed:!cache.has(token)})
  };
  const user={id:mode==='wrong account'?'other':actor},session={user,access_token:'fake'};
  const client={auth:{signInWithPassword:()=>({data:{session,user}}),getUser:()=>({data:{user}}),getSession:()=>({data:{session}}),
    signOut(){signedOut=true;return {error:mode==='failed signout'};}},
   storage:{from:()=>({list:path=>({data:files.has(path)?[{name:'part-0.m4a'}]:[]}),remove(paths){for(const p of paths)files.delete(p.split('/').slice(0,2).join('/'));return {};}})},
   from(table){
    const rows={a17_probe_jobs:jobs,a17_probe_parts:parts,a17_direct_slots:slots}[table];
    let op,id;
    return {select(){return this;},eq(k,v){if(k!=='user_id')id=v.replace(/^test-/,'');return this;},in(){return this;},
     upsert(row){rows.set(row.current_job_id,row);return {};},update(row){op=row;return this;},delete(){op='delete';return this;},
     single(){if(op)Object.assign(rows.get(id),op);return {data:rows.get(id)};},
     then(ok){if(op==='delete')rows.delete(id);ok({data:rows.has(id)?[rows.get(id)]:[]});}};
   },
   functions:{invoke(name,{body:{jobId:id}}){
    assert.equal(name,'a17-direct-speech');calls.push(id);
    if(mode==='missing key')return {error:true};
    slots.set(id,{job:id});files.delete(actor+'/'+id);
    const text=mode==='wrong phrase'?'mismatch':clips.find(f=>f.id===id).expected+'.';
    parts.set(id,{text});return {data:{text,partIndex:0,reused:false,providerStatus:200}};
   }}};
  const module={exports:{}};
  vm.runInNewContext(bundle.outputFiles[0].text,{module,native,crypto,Response,setTimeout,console:{warn(){},error(){}},
   localStorage:{setItem:(k,v)=>local.set(k,v),getItem:k=>local.get(k)??null,removeItem:k=>local.delete(k)}});
  const run=module.exports.exercise(client,native,'fake',()=>{},async()=>{});
  if(mode==='success')await run;else await assert.rejects(run);
  assert.ok(signedOut);
  assert.equal(jobs.size+parts.size+files.size+cache.size+local.size,0);
  assert.deepEqual(calls,clips.slice(0,mode==='wrong account'?0:['wrong phrase','missing key'].includes(mode)?1:2).map(f=>f.id));
  if(mode==='success')assert.deepEqual(uploads,[cancelId,clips[0].id,clips[0].id,clips[1].id]);
 });
}
