import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {actor,origin,clips} from './fixtures.mjs';
import {sermons,verifyJoin} from './multipart.mjs';
import {deviceWindow} from './multipart-window.mjs';

const commit='a'.repeat(40),expiry=new Date(Date.now()+600000).toISOString();
const receipt={signedInternalOnly:true,generatedAudioOnly:true,buildNumber:326,
 bundleId:'com.rfgforge.solapath.staging',sourceCommit:commit,
 multipart:sermons.map(f=>({...f,parts:f.parts.map(p=>({size:2000,seconds:30,hash:createHash('sha256').update(p).digest('hex')}))}))};
test('Reject stale archives, duplicate boundaries and excess duration',()=>{
 assert.throws(()=>deviceWindow(expiry,receipt,'b'.repeat(40)));
 const other=structuredClone(receipt);
 other.multipart[0].parts[0].seconds=80;
 assert.throws(()=>deviceWindow(expiry,other,commit));
 for(const f of sermons){
  assert.throws(()=>verifyJoin(f.parts.join(' '),f));
  assert.throws(()=>verifyJoin(f.parts[0],f));
 }
});
test('Multipart handler checks the exact audio, job, index and context before consuming a slot',async()=>{
 const {edge}=deviceWindow(expiry,receipt,commit);
 const slots=new Set(),requests=[];
 let serve,bytes,id;
 const client={auth:{getUser:()=>({data:{user:{id:actor}}})},
  storage:{from:()=>({download:()=>({data:new Blob([bytes])}),remove:()=>({})})},
  from:table=>({select(){return this;},eq(){return this;},
   maybeSingle:()=>({data:table==='a17_probe_jobs'?{status:'processing',current_job_id:id,part_count:2}:null}),
   insert({job,part_index}){
    assert.equal(table,'a17_direct_slots');
    const key=job+':'+part_index;if(slots.has(key))return {error:true};
    slots.add(key);return {};
   }
  })};
 const env={SUPABASE_URL:origin,SUPABASE_ANON_KEY:'fake',A17_OPENAI_API_KEY:'test'};
 vm.runInNewContext(ts.transpileModule(edge,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  exports:{},require:()=>({createClient:()=>client}),Response,Request,Blob,FormData,crypto,AbortSignal,Uint8Array,console:{error(){}},
  Deno:{serve:fn=>serve=fn,env:{get:k=>env[k]}},
  fetch:async(url,opts)=>{assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');requests.push(opts.body.get('prompt'));throw Error('simulated timeout');}
 });
 const send=(i,previousTail)=>serve(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer test'},
  body:JSON.stringify({jobId:id,recordingId:'test-'+id,partCount:2,partIndex:i,storagePath:actor+'/'+id+'/part-'+i+'.m4a',previousTail})}));
 id=clips[0].id;assert.equal((await send(0,'')).status,400);
 for(const f of sermons){
  id=f.id;
  for(const i of [0,1]){
   const tail=i?f.seam:'';
   bytes=f.parts[1-i];assert.equal((await send(i,tail)).status,400);
   bytes=f.parts[i];assert.equal((await send(i,'unexpected')).status,400);
   assert.equal((await send(i,tail)).status,502);
   assert.equal((await send(i,tail)).status,409);
  }
 }
 assert.deepEqual(requests,[null,sermons[0].seam,null,sermons[1].seam]);
});
