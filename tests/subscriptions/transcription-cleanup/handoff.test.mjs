// Run the real client, Edge handler and cleanup code against isolated in-memory adapters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

function compile(path) {
  return ts.transpileModule(readFileSync(path, 'utf8').replaceAll('import.meta.env', '({VITE_SUPABASE_URL:"https://storage.invalid"})'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const handler = compile('supabase/functions/transcribe-sermon-part/index.ts');
const libs = ['transcriptionCleanupQueue','transcriptionTempCleanup','transcriptionCleanupRetry','sermonTranscription']
  .map(name => [name, compile('src/lib/' + name + '.ts')]);

function fixture(answers, hooks = {}) {
  const owner = randomUUID();
  const state = { account: owner, texts: [], prompts: [], uploads: [], saved: [], cleaned: 0, replies: [] };
  const rows = {sermon_transcripts: [], sermon_transcript_parts: []};
  const objects = new Map([['peer/control', new Blob(['untouched'])]]);
  const queue = new Map();
  const storage = {
    download: async path => {
      const data = objects.get(path);
      await hooks.download?.(state);
      return {data};
    },
    list: async path => ({data: [...objects.keys()].filter(k => k.startsWith(path+'/')).map(k=>({name:k.slice(path.length+1)}))}),
    remove: async paths => {
      if (hooks.removeError?.(paths)) return {error:{message:'retry'}};
      for (const path of paths) objects.delete(path);
      return {};
    },
  };
  const api = {
    storage: {from: name => {assert.equal(name,'sermon-transcription-temp');return storage;}},
    auth: {
      getSession: async () => ({data:{session:{user:{id:state.account},access_token:'synthetic'}}}),
      getUser: async token => ({data:{user:token==='synthetic'?{id:owner}:null}}),
    },
    from(table) {
      const filters = [];
      const matches = row => filters.every(fn=>fn(row));
      let action;
      const q = {
        select: () => q,
        eq: (k,v) => {filters.push(row=>row[k]===v);return q;},
        in: (k,values) => {filters.push(row=>values.includes(row[k]));return q;},
        update: values => {action=values;return q;},
        single: async () => {
          const row=rows[table].find(matches);
          return {data:row ? Object.assign(row,action) : null};
        },
        maybeSingle: async () => ({data:rows[table].find(matches)??null}),
        upsert: async (row,options) => {
          const old=rows[table].find(r=>options.onConflict.split(',').every(k=>r[k]===row[k]));
          if (!old) rows[table].push(row);
          else if (!options.ignoreDuplicates) Object.assign(old,row);
          return {};
        },
        delete: () => {action='delete';return q;},
        then(resolve) {
          assert.equal(action,'delete');
          rows[table]=rows[table].filter(r=>!matches(r));
          resolve({});
        },
      };
      return q;
    },
  };
  const globals = {console:{warn(){},error(){}}, Response, Request, FormData, AbortSignal, Error, setTimeout, crypto:{randomUUID}};
  let serve;
  vm.runInNewContext(handler, {
    ...globals, exports:{}, Deno:{serve:fn=>{serve=fn;},env:{get:()=> 'synthetic'}},
    require:()=>({createClient:()=>api}),
    fetch: async (url,{body,method})=>{
      assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
      assert.equal(method,'POST');
      const part=body.get('file');
      state.prompts.push(body.get('prompt'));
      state.texts.push(await part.text());
      const index=Number(part.name.match(/^part-(\d+)\.m4a$/)[1]);
      return await hooks.provider?.(state,index) ?? Response.json({text:answers[index]});
    },
  });
  api.functions={invoke:async (name,{body})=>{
    assert.equal(name,'transcribe-sermon-part');
    const response=await serve(new Request('https://edge.invalid',{method:'POST',headers:{Authorization:'Bearer synthetic'},
      body:JSON.stringify(hooks.request?.(body)??body)}));
    state.replies.push(response.status);
    if (!response.ok) return {error:{context:response}};
    const data=await response.json();
    await hooks.reply?.(state,data);
    return {data};
  }};
  const modules = {
    '@/lib/supabase':{supabase:api},
    '@/lib/sermonRecordingStore':{saveSermonTranscript:async t=>state.saved.push(t.text),deleteSermonTranscript:async()=>state.saved.pop()},
    '@/lib/sermonRecorderNative':{sermonRecorderNative:{
      prepareTranscriptionParts:async()=>({token:'local',parts:answers.map(()=>({}))}),
      uploadTranscriptionPart:async({uploadUrl,partIndex})=>{
        state.uploads.push(partIndex);
        objects.set(uploadUrl.split('/sermon-transcription-temp/')[1],new Blob(['sample-'+partIndex],{type:'audio/mp4'}));
        return {success:true};
      },
      cleanupTranscriptionParts:async()=>{state.cleaned++;},
      cancelTranscriptionUploads:async()=>({settled:true}),
    }},
  };
  for(const [name,source] of libs) {
    const exports={};
    vm.runInNewContext(source,{...globals,exports,require:key=>modules[key],
      localStorage:{getItem:k=>queue.get(k)??null,setItem:(k,v)=>queue.set(k,v),removeItem:k=>queue.delete(k)}});
    modules['@/lib/'+name]=exports;
  }
  const client=modules['@/lib/sermonTranscription'];
  const job=client.createTranscriptionJob('fixture');
  return Object.assign(state,{job,rows,objects,queue,owner,
    run:()=>client.runTranscriptionJob(job,'sample.m4a',()=>{}),
    cancel:()=>client.cancelTranscriptionJob(job),
    retry:()=>modules['@/lib/transcriptionCleanupRetry'].retryTerminalAudioCleanup(owner)});
}

function closed(f,cleaned=1) {
  assert.deepEqual([...f.objects.keys()],['peer/control']);
  assert.equal(f.rows.sermon_transcripts.length+f.rows.sermon_transcript_parts.length,0);
  assert.equal(f.queue.size,0);
  assert.equal(f.cleaned,cleaned);
}
for (const [name,first,second,full] of [
  ['English','We walk by faith','walk by faith today','We walk by faith today'],
  ['Spanish','Caminamos por la fe','por la fe hoy','Caminamos por la fe hoy'],
]) test(name+' multipart handoff preserves the phrase once and closes the job',async()=>{
  const f=fixture([first,second]);
  assert.equal((await f.run()).text,full);
  assert.deepEqual(f.saved,[full]);
  assert.deepEqual(f.texts,['sample-0','sample-1']);
  assert.deepEqual(f.prompts,[null,first]);
  closed(f);
});
test('a mismatched reply cannot populate a different part',async()=>{
  const f=fixture(['wrong slot'],{reply:(_,data)=>{data.partIndex=1;}});
  await assert.rejects(f.run(),{stage:'edge_function_failed'});
  assert.equal(f.job.texts.length,0);
  assert.deepEqual(f.saved,[]);
});
test('switching accounts while the response is returning discards the text',async()=>{
  const f=fixture(['private'],{reply:s=>{s.account=randomUUID();}});
  await assert.rejects(f.run(),/sign in again/);
  assert.equal(f.job.texts.length,0);
  assert.deepEqual(f.saved,[]);
});
for (const phase of ['download','provider']) test('cancel during '+phase+' prevents late transcript writes',async()=>{
  const f=fixture(['late'],{[phase]:async s=>{await s.cancel();}});
  await assert.rejects(f.run());
  assert.equal(f.texts.length,phase==='download'?0:1);
  assert.deepEqual(f.replies,[409]);
  assert.deepEqual(f.saved,[]);
  closed(f);
});
test('retry after a provider error sends only unfinished parts',async()=>{
  let fail=true;
  const f=fixture(['one','two'],{provider:(_,i)=>fail&&i===1?new Response(null,{status:503}):undefined});
  await assert.rejects(f.run(),{stage:'provider_failed'});
  assert.equal(f.objects.size,1);
  fail=false;
  assert.equal((await f.run()).text,'one two');
  assert.deepEqual(f.uploads,[0,1,1]);
  assert.deepEqual(f.prompts,[null,'one','one']);
  closed(f);
});
test('cleanup failure preserves the saved result and exposes cleanup-only retry',async()=>{
  let offline=true;
  const f=fixture(['done'],{removeError:()=>offline});
  await assert.rejects(f.run(),e=>e.constructor.name==='TranscriptionCleanupError'&&e.transcript.text==='done');
  assert.deepEqual(f.saved,['done']);
  assert.equal(f.queue.size,1);
  assert.equal(f.objects.size,2);
  offline=false;
  assert.equal((await f.run()).text,'done');
  assert.equal(f.texts.length,1);
  assert.deepEqual(f.saved,['done']);
  closed(f,2);
});
test('a foreign storage path stops before provider access',async()=>{
  const f=fixture(['unused'],{request:b=>({...b,storagePath:'peer/control'})});
  await assert.rejects(f.run());
  assert.deepEqual(f.replies,[400]);
  assert.equal(f.texts.length,0);
  assert.deepEqual([...f.objects.keys()],['peer/control']);
});
test('a concurrent retry uses the text that won the database insert',async()=>{
  const f=fixture(['late'],{provider:s=>{
    s.rows.sermon_transcript_parts.push({user_id:s.owner,job_id:s.job.jobId,recording_id:s.job.recordingId,part_index:0,text:'first'});
  }});
  assert.equal((await f.run()).text,'first');
  closed(f);
});
test('a replaced job cannot write into the new recording during transcription',async()=>{
  const next=randomUUID();
  const f=fixture(['late'],{provider:s=>{s.rows.sermon_transcripts[0].current_job_id=next;}});
  await assert.rejects(f.run());
  assert.deepEqual(f.replies,[409]);
  assert.equal(f.rows.sermon_transcripts[0].current_job_id,next);
  assert.equal(f.rows.sermon_transcript_parts.length,0);
  assert.deepEqual(f.saved,[]);
});
test('the last permitted part passes and previous context stays bounded',async()=>{
  const f=fixture(Array.from({length:12},(_,i)=>String(i).padEnd(340,'a')));
  await f.run();
  assert.equal(f.texts.length,12);
  assert.ok(f.prompts.slice(1).every(p=>p.length===300));
  closed(f);
});
for (const n of [0,13]) test('unsupported part count '+n+' stops before any upload',async()=>{
  const f=fixture(Array(n).fill('unused'));
  await assert.rejects(f.run(),{stage:'native_prepare_failed'});
  assert.equal(f.cleaned,1);
  assert.equal(f.uploads.length,0);
  assert.equal(f.texts.length,0);
});
test('the Edge handler independently rejects an excessive part count',async()=>{
  const f=fixture(['unused'],{request:b=>({...b,partCount:13})});
  await assert.rejects(f.run());
  assert.deepEqual(f.replies,[400]);
  assert.equal(f.texts.length,0);
});

test('completion verifies its own audio even when the durable queue exceeds one drain',async()=>{
 const f=fixture(['done']);const old=Array.from({length:11},randomUUID);
 f.queue.set('solapath.transcriptionCleanup.v1.'+f.owner,JSON.stringify(old));
 for(const id of old)f.objects.set(f.owner+'/'+id+'/part-0.m4a',new Blob(['older job']));
 assert.equal((await f.run()).text,'done');
 assert.equal(f.objects.has(f.owner+'/'+f.job.jobId+'/part-0.m4a'),false);
 assert.equal(f.objects.has(f.owner+'/'+old[10]+'/part-0.m4a'),true);
 assert.equal(f.texts.length,1);assert.deepEqual(f.saved,['done']);
});
test('an unrelated queued cleanup failure does not hide successful cleanup of this transcript',async()=>{
 const older=randomUUID();const f=fixture(['done'],{removeError:paths=>paths.some(p=>p.includes(older))});
 f.queue.set('solapath.transcriptionCleanup.v1.'+f.owner,JSON.stringify([older]));
 f.objects.set(f.owner+'/'+older+'/part-0.m4a',new Blob(['older job']));
 assert.equal((await f.run()).text,'done');
 assert.equal(f.objects.has(f.owner+'/'+f.job.jobId+'/part-0.m4a'),false);
 assert.equal(f.objects.has(f.owner+'/'+older+'/part-0.m4a'),true);assert.equal(f.cleaned,1);
});
