import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {actor,origin,clips} from '../cloud/fixtures.mjs';
import {sermons,verifyJoin} from './fixtures.mjs';
import {deviceWindow} from './window.mjs';

const commit='a'.repeat(40),expiry=new Date(Date.now()+600000).toISOString();
const receipt={signedInternalOnly:true,generatedAudioOnly:true,nativeSplitting:true,buildNumber:333,
 bundleId:'com.rfgforge.solapath.staging',sourceCommit:commit,
 longform:sermons.map((f,i)=>({lang:f.lang,id:f.id,size:2400000,seconds:390,hash:String(i).repeat(64),timings:{opening:352,seam:4.8,closing:25}}))};
function audio(seconds){
 const box=(kind,b)=>{const r=Buffer.alloc(b.length+8);r.writeUInt32BE(r.length);r.write(kind,4);b.copy(r,8);return r;};
 const h=Buffer.alloc(24);h.writeUInt32BE(1000,12);h.writeUInt32BE(seconds*1000,16);
 return Buffer.concat([box('ftyp',Buffer.from('M4A ')),box('moov',box('mvhd',h)),box('mdat',Buffer.alloc(1200))]);
}
test('Long audio handler checks duration, job, index and context before consuming a slot',async()=>{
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
  exports:{},require:()=>({createClient:()=>client}),Response,Request,Blob,FormData,crypto,AbortSignal,Uint8Array,ArrayBuffer,DataView,console:{error(){}},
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
   bytes=audio(i?363:33);assert.equal((await send(i,tail)).status,400);
   bytes=audio(i?33:363);assert.equal((await send(i,'unexpected')).status,400);
   assert.equal((await send(i,tail)).status,502);
   assert.equal((await send(i,tail)).status,409);
  }
 }
 assert.deepEqual(requests,[null,sermons[0].seam,null,sermons[1].seam]);
});
