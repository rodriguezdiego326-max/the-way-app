import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {JSDOM} from 'jsdom';
import {build} from 'esbuild';
import {samples} from './sermon-samples.mjs';
import {actor} from './fixtures.mjs';
import {prepareAudio} from './long-audio.mjs';

const bundle=await build({
  stdin:{loader:'jsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client';
    import {LanguageProvider} from '@/lib/i18n';
    import {useSermonTranscription} from '@/hooks/useSermonTranscription';
    import Panel from '@/components/sermon/SermonTranscriptionPanel';
    function Detail(){
      const state=useSermonTranscription('ea6d928b-e606-42af-970e-f6214ec4d8e9','source.m4a','${actor}');
      window.state=state;
      return <Panel meta={{profileId:'${actor}',fileName:'source.m4a'}} transcription={state}
        onOpenTranscript={()=>window.opened=state.transcript.text}/>;
    }
    createRoot(document.getElementById('app')).render(<LanguageProvider><Detail/></LanguageProvider>);
  `},
  tsconfig:'tsconfig.app.json',jsx:'automatic',bundle:true,write:false,
  define:{'import.meta.env.VITE_SUPABASE_URL':'"https://example.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"test"'},
  plugins:[{name:'offline',setup(b){
    b.onResolve({filter:/^@\/lib\/(supabase|sermonRecordingStore|sermonRecorderNative)$/},()=>({path:'mock',namespace:'offline'}));
    b.onLoad({filter:/.*/,namespace:'offline'},()=>({contents:`
      export const {supabase,sermonRecorderNative}=window;
      export const isSermonAccountErasureActive=()=>false;
      export const getSermonTranscript=async()=>null;
      export const saveSermonTranscript=t=>window.saved.push(t);
      export const deleteSermonTranscript=()=>window.saved.length=0;`}));
  }}]
});

for(const lang of ['en','es'])test('Sermon Assistant 390 seconds, interrupt part two and resume — '+lang,async t=>{
  const dir=mkdtempSync(tmpdir()+'/sermon-');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const audio=prepareAudio(dir,lang);
  const dom=new JSDOM('<div id="app"></div>',{url:'https://example.invalid',runScripts:'outside-only'});
  const w=dom.window,doc=w.document;
  t.after(()=>w.close());
  w.localStorage.setItem('solapath_ui_language',lang);
  w.Response=Response;
  w.saved=[];
  const es=lang==='es';
  const boundary=es?'Caminamos por la fe y amamos a nuestros prójimos':'We walk by faith and we love our neighbors';
  const first=samples[lang].replace(/\s+/g,' ')+' '+boundary;
  const last=es?'Vivamos con esperanza.':'Let us live with hope.';
  const files=new Map(),uploads=[],calls=[],gates=[];
  let job,cleaned=0,prepared=0;
  function pause(){return new Promise(resolve=>gates.push(resolve));}
  w.sermonRecorderNative={
    prepareTranscriptionParts({token}){
      prepared++;
      return {token,parts:audio.map((bytes,partIndex)=>({partIndex,sizeBytes:bytes.length,
        startMs:partIndex?357000:0,endMs:partIndex?390000:363000}))};
    },
    async uploadTranscriptionPart({jobId,partIndex:i,uploadUrl}){
      const path=actor+'/'+jobId+'/part-'+i+'.m4a';
      assert.ok(uploadUrl.endsWith('/'+path));
      uploads.push(i);files.set(path,audio[i]);await pause();return {success:true};
    },
    cleanupTranscriptionParts(){cleaned++;},
  };
  w.supabase={
    auth:{getSession:()=>({data:{session:{user:{id:actor},access_token:'offline'}}})},
    storage:{from:()=>({list:path=>({data:[...files.keys()].filter(p=>p.startsWith(path+'/')).map(p=>({name:p.split('/').pop()}))}),
      remove(paths){paths.forEach(p=>files.delete(p));return {};}})},
    from(table){
      return {upsert(row){job=row;return {};},update(row){Object.assign(job,row);return this;},
        eq(){return this;},in(){return this;},select(){return this;},single:()=>({data:job}),maybeSingle:()=>({data:job}),
        delete(){if(table==='sermon_transcripts')job=null;return this;}};
    },
    functions:{async invoke(name,{body}){
      assert.equal(name,'transcribe-sermon-part');
      const {partIndex:i,storagePath,previousTail,partCount}=body;
      assert.equal(partCount,2);assert.equal(files.get(storagePath),audio[i]);
      assert.equal(previousTail,i?first.slice(-300):'');
      calls.push(i);await pause();
      if(calls.length===2)return {error:{context:Response.json({error:"audio_missing"},{status:404})}};
      files.delete(storagePath);
      return {data:{partIndex:i,text:i?boundary.normalize('NFD')+'. '+last:first}};
    }}
  };
  w.eval(bundle.outputFiles[0].text);
  const button=label=>[...doc.querySelectorAll('button')].find(b=>b.textContent.trim()===label);
  async function until(ok){
    for(let i=0;i<400;i++){if(ok())return;await new Promise(r=>setTimeout(r,5));}
    assert.fail(doc.body.textContent+' '+JSON.stringify({uploads,calls}));
  }
  const start=es?'Transcribir sermón':'Transcribe Sermon';
  await until(()=>button(start));button(start).click();
  await until(()=>doc.querySelector('dialog,[role=dialog]'));
  assert.equal(prepared,0);
  button(es?'Continuar y transcribir':'Continue & Transcribe').click();
  async function step(value,label){
    await until(()=>gates.length&&doc.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')===String(value));
    assert.ok(doc.body.textContent.includes(label));gates.shift()();
  }
  const upload=es?'Subiendo parte':'Uploading part',transcribe=es?'Transcribiendo parte':'Transcribing part';
  await step(0,upload);await step(25,upload);await step(50,transcribe);await step(75,transcribe);
  const retry=es?'Intentar de nuevo':'Try Again';
  await until(()=>button(retry));
  assert.equal(files.size,0);assert.equal(w.saved.length,0);
  const race=w.state.retry;
  button(retry).click();race();
  await step(25,upload);await step(75,transcribe);
  await until(()=>w.state.transcript);
  await until(()=>doc.body.textContent.includes(es?'Transcripción lista':'Transcript ready'));
  doc.querySelector('button').click();
  assert.equal(w.opened,first+' '+last);
  assert.deepEqual(uploads,[0,1,1]);assert.deepEqual(calls,[0,1,1]);
  assert.equal(prepared,1);assert.equal(cleaned,1);assert.equal(job,null);
  assert.equal(w.saved.length,1);assert.equal(files.size,0);
});
