import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {render} from './direct-edge.mjs';
const actor='86282b29-ff25-40d3-a971-19405976320d';
const jobId='ea6d928b-e606-42af-970e-f6214ec4d8e1';
const src=render(new Date(Date.now()+600000).toISOString());
function mock({key='fake',id=actor,bytes='fixture',fail=false}={}){
  // Substitute an in-memory test digest only in the VM, never in deployment.
  const code=src.replace('70fb33c9efa9c72b1ba68110ed398cade88b98c54c7f8522b07ca903afd987d6',createHash('sha256').update('fixture').digest('hex'));
  let serve,part,claimed=false;
  const state={requests:0,removals:0};
  const api={auth:{getUser:()=>({data:{user:{id}}})},
    storage:{from:()=>({download:()=>({data:new Blob([bytes])}),remove:()=>{state.removals++;return {};}})},
    from:table=>({
      select(){return this;},eq(){return this;},
      maybeSingle:()=>({data:table==='a17_probe_jobs'?{status:'processing',current_job_id:jobId,part_count:1}:part}),
      upsert(row){part=row;return {};},
      insert(row){assert.equal(table,'a17_direct_slots');assert.equal(row.job,jobId);const error=claimed;claimed=true;return {error};}
    })};
  const env={SUPABASE_URL:'https://axlfbhiedcrefyffmfvs.supabase.co',SUPABASE_ANON_KEY:'fake',A17_OPENAI_API_KEY:key};
  vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    exports:{},require:()=>({createClient:()=>api}),Response,Request,Blob,FormData,crypto,AbortSignal,Uint8Array,console:{error(){}},
    Deno:{serve:fn=>serve=fn,env:{get:k=>env[k]}},
    fetch:async(url,opts)=>{state.requests++;assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');assert.equal(opts.redirect,'error');
      if(fail)throw Error('timeout');return Response.json({text:'sample'});}
  });
  state.send=(override={})=>serve(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer fake'},
    body:JSON.stringify({jobId,recordingId:'test-'+jobId,partCount:1,partIndex:0,storagePath:id+'/'+jobId+'/part-0.m4a',...override})}));
  return state;
}
test('Only configured synthetic requests can dispatch',async()=>{
  assert.throws(()=>render('2000-01-01'));
  assert.throws(()=>render(new Date(Date.now()+3600000).toISOString()));
  for(const [options,input,status] of [[{key:''},{},500],[{id:'other'},{},400],[{bytes:'wrong'},{},400],[{},{previousTail:'extra'},400]]){
    const m=mock(options);assert.equal((await m.send(input)).status,status);assert.equal(m.requests,0);
  }
});
test('Uncertain outcome consumes the slot',async()=>{
  const m=mock({fail:true});assert.equal((await m.send()).status,502);assert.equal((await m.send()).status,409);assert.equal(m.requests,1);
});
test('Store and clean up once, replay without a second provider call',async()=>{
  const m=mock();assert.equal((await (await m.send()).json()).providerStatus,200);assert.equal(m.removals,1);
  assert.equal((await (await m.send()).json()).reused,true);assert.equal(m.requests,1);
});
