import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const key of ['window','document','HTMLElement','Node'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement:h,act,StrictMode}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const mocks={
 '@/lib/transcriptionRecovery':`export const beginDurableJob=(job,owner)=>{job.ownerId=owner};export const releaseDurableJob=()=>{};export const recoverRecording=async()=>true;`,
 '@/lib/sermonRecordingStore':`export const getSermonTranscript=(...a)=>globalThis.__handoff.read(...a); export const deleteSermonTranscript=(...a)=>globalThis.__handoff.remove(...a);`,
 '@/lib/sermonTranscription':`export class TranscriptionCancelledError extends Error{}; export class TranscriptionError extends Error{};
 export const TRANSCRIPT_FAILURE_MESSAGE='Unable to finish transcript';
 export const TRANSCRIPT_CLEANUP_FAILURE_MESSAGE='Temporary cleanup incomplete';
 export const TRANSCRIPT_SAVED_CLEANUP_MESSAGE='Transcript saved; cleanup incomplete';
 export class TranscriptionCleanupError extends TranscriptionError{constructor(transcript){super(TRANSCRIPT_SAVED_CLEANUP_MESSAGE);this.transcript=transcript;}}
 export const createTranscriptionJob=(recordingId)=>({recordingId,jobId:'job-'+(++globalThis.__handoff.serial),ownerId:null,cancelled:false});
 export const runTranscriptionJob=(...a)=>globalThis.__handoff.run(...a).catch(e=>{if(e.savedTranscript){a[0].completedTranscript=e.savedTranscript;throw new TranscriptionCleanupError(e.savedTranscript);}throw e;});
 export const cancelTranscriptionJob=(job)=>{job.cancelled=true;return globalThis.__handoff.cancel(job);};
 export const discardServerTranscript=(...a)=>globalThis.__handoff.discard(...a);`,
};
const bundle=await build({entryPoints:['src/hooks/useSermonTranscription.ts'],tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'fake-transports',setup(b){
 b.onResolve({filter:/^react$/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
 b.onResolve({filter:/^@\//},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fixture'}:undefined);
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path]}));
}}]});
const {useSermonTranscription}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const later=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const transcript=id=>({recordingId:id,text:'private text for '+id,createdAt:'2026-12-14T20:00:00Z'});
async function fixture(t,{strict=false,read=async()=>null}={}){
 const state={serial:0,reads:[],runs:[],cancels:[],removed:[],discards:[],cancelResult:true,read(id){this.reads.push(id);return read(id);},
  run(job,fileName,progress){const pending=later();this.runs.push({job,fileName,progress,...pending});return pending.promise;},
  async cancel(job){this.cancels.push(job);return this.cancelResult;},async remove(id){this.removed.push(id);},async discard(id){this.discards.push(id);}};
 globalThis.__handoff=state;
 let current;const renders=[];
 function Harness({id,owner='owner-a',file=id+'.m4a'}){current=useSermonTranscription(id,file,owner);renders.push({id,owner,...current});return h('p',null,current.transcript?.text??'');}
 const root=createRoot(document.getElementById('root'));
 let mounted=true;
 const render=async(id,owner='owner-a',file=id+'.m4a')=>act(async()=>root.render(strict?h(StrictMode,null,h(Harness,{id,owner,file})):h(Harness,{id,owner,file})));
 const unmount=async()=>{if(mounted){mounted=false;await act(async()=>root.unmount());}};
 t.after(async()=>{for(const run of state.runs)run.resolve(transcript(run.job.recordingId));await act(async()=>{});await unmount();});
 return {state,renders,render,unmount,get current(){return current;}};
}
after(()=>dom.window.close());

test('late transcript reads cannot replace the selected recording or its loading state',async t=>{
 const a=later(),b=later();const f=await fixture(t,{read:id=>id==='a'?a.promise:b.promise});
 await f.render('a');await f.render('b');
 await act(async()=>a.resolve(transcript('a')));
 assert.equal(f.current.transcript,null);assert.equal(f.current.loaded,false);
 await act(async()=>b.resolve(transcript('b')));
 assert.equal(f.current.transcript.recordingId,'b');assert.equal(f.current.loaded,true);
 assert.ok(f.renders.filter(r=>r.id==='b').every(r=>r.transcript?.recordingId!=='a'));
});
test('a ready transcript is hidden immediately when the selected recording changes',async t=>{
 const b=later();const f=await fixture(t,{read:id=>id==='a'?Promise.resolve(transcript('a')):b.promise});
 await f.render('a');assert.equal(f.current.transcript.recordingId,'a');await f.render('b');
 assert.equal(f.current.transcript,null);assert.equal(f.current.loaded,false);
 assert.ok(f.renders.filter(r=>r.id==='b').every(r=>r.transcript===null));
 await act(async()=>b.resolve(null));
});
test('an unverified recording owner cannot load or start transcription',async t=>{
 const f=await fixture(t);await f.render('a',null,null);
 await act(async()=>f.current.start());
 assert.deepEqual(f.state.reads,[]);assert.equal(f.state.runs.length,0);
});
test('duplicate starts and retries dispatch only once and bind the original owner',async t=>{
 const f=await fixture(t);await f.render('a');
 await act(async()=>{void f.current.start();void f.current.start();void f.current.retry();});
 assert.equal(f.state.runs.length,1);assert.equal(f.state.runs[0].job.ownerId,'owner-a');
 await act(async()=>f.state.runs[0].reject(Error('provider failed')));
 assert.equal(f.current.canRetry,true);
 await act(async()=>{void f.current.retry();void f.current.retry();});
 assert.equal(f.state.runs.length,2);assert.equal(f.state.runs[0].job,f.state.runs[1].job);
 await act(async()=>f.state.runs[1].resolve(transcript('a')));
 assert.equal(f.current.transcript.recordingId,'a');
});
test('changing owner cancels the old job and ignores its late progress and completion',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});
 const old=f.current;await f.render('a','owner-b');
 assert.equal(f.state.cancels.length,1);assert.equal(f.state.runs[0].job.cancelled,true);
 await act(async()=>{f.state.runs[0].progress({stage:'finalizing'});f.state.runs[0].resolve(transcript('a'));});
 assert.equal(f.current.transcript,null);assert.equal(f.current.status,'idle');
 await act(async()=>{void old.start();void old.retry();});assert.equal(f.state.runs.length,1);
});
test('leaving the screen stops its unfinished job without deleting the original recording',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});await f.unmount();
 assert.equal(f.state.cancels.length,1);assert.equal(f.state.runs[0].job.cancelled,true);
 assert.deepEqual(f.state.removed,[]);
});
test('incomplete cancellation stays visible and is retryable without another transcription',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});
 f.state.cancelResult=false;let cancellation;
 await act(async()=>{cancellation=f.current.cancel().catch(e=>e);f.state.runs[0].resolve(transcript('a'));await cancellation;});
 assert.equal(f.current.status,'cleanup_failed');assert.equal(f.current.transcript,null);assert.equal(f.current.canRetry,false);
 await act(async()=>{void f.current.start();void f.current.retry();});assert.equal(f.state.runs.length,1);
 f.state.cancelResult=true;await act(async()=>f.current.cancel());
 assert.equal(f.current.status,'idle');assert.equal(f.state.cancels.length,3);
});
test('cancellation is shared and a stopped job cannot publish a late success',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});
 await act(async()=>{const a=f.current.cancel(),b=f.current.cancel();assert.equal(a,b);f.state.runs[0].resolve(transcript('a'));await a;});
 assert.equal(f.state.cancels.length,2);assert.equal(f.current.transcript,null);assert.equal(f.current.status,'idle');
});
test('Strict Mode ignores the abandoned initial read',async t=>{
 const a=later();let reads=0;const f=await fixture(t,{strict:true,read:()=>++reads===1?a.promise:Promise.resolve(null)});
 await f.render('a');await act(async()=>a.resolve(transcript('a')));
 assert.equal(f.current.transcript,null);assert.equal(f.current.loaded,true);
});

test('cancellation rechecks cleanup after an in-flight preparation or write settles',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});
 let cancelling;
 await act(async()=>{cancelling=f.current.cancel().catch(e=>e);});
 assert.equal(f.current.status,'cancelling');assert.equal(f.state.cancels.length,1);
 f.state.cancelResult=false;
 await act(async()=>{f.state.runs[0].resolve(transcript('a'));await cancelling;});
 assert.equal(f.state.cancels.length,2);assert.equal(f.current.status,'cleanup_failed');assert.equal(f.current.transcript,null);
});
test('a rejected server deletion preserves the local transcript',async t=>{
 const f=await fixture(t,{read:async id=>transcript(id)});await f.render('a');
 f.state.discard=async()=>{throw Error('offline');};
 await act(async()=>assert.rejects(f.current.removeTranscript(),/offline/));
 assert.deepEqual(f.state.removed,[]);assert.equal(f.current.transcript.recordingId,'a');
});
test('an account change during transcript deletion does not continue local removal',async t=>{
 const f=await fixture(t,{read:async id=>transcript(id)});await f.render('a');const pending=later();
 f.state.discard=()=>pending.promise;let removal;
 await act(async()=>{removal=f.current.removeTranscript();});await f.render('b','owner-b');
 await act(async()=>{pending.resolve();await removal;});
 assert.deepEqual(f.state.removed,[]);assert.equal(f.current.transcript.recordingId,'b');
});

test('a saved transcript stays available through cleanup-only retries without a new run',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});
 await act(async()=>f.state.runs[0].reject({savedTranscript:transcript('a')}));
 assert.equal(f.current.transcript.recordingId,'a');assert.equal(f.current.status,'cleanup_failed');assert.equal(f.current.canRetry,false);assert.match(f.current.error,/Transcript saved/);
 await act(async()=>{void f.current.start();void f.current.retry();});assert.equal(f.state.runs.length,1);
 f.state.cancelResult=false;await act(async()=>assert.rejects(f.current.cancel()));
 assert.equal(f.current.transcript.recordingId,'a');assert.equal(f.current.status,'cleanup_failed');assert.match(f.current.error,/Transcript saved/);
 f.state.cancelResult=true;await act(async()=>f.current.cancel());
 assert.equal(f.current.status,'idle');assert.equal(f.current.transcript.recordingId,'a');assert.equal(f.state.runs.length,1);
});
test('late cleanup failure cannot expose a completed transcript after account change',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});await f.render('b','owner-b');
 await act(async()=>f.state.runs[0].reject({savedTranscript:transcript('a')}));
 assert.equal(f.current.transcript,null);assert.ok(f.renders.filter(r=>r.owner==='owner-b').every(r=>r.transcript===null));
});
test('a session failure after saving cannot offer a non-working transcription retry',async t=>{
 const f=await fixture(t);await f.render('a');await act(async()=>{void f.current.start();});
 f.state.runs[0].job.completedTranscript=transcript('a');
 await act(async()=>f.state.runs[0].reject(Error('session expired during cleanup')));
 assert.equal(f.current.status,'cleanup_failed');assert.equal(f.current.canRetry,false);assert.equal(f.current.transcript.recordingId,'a');
 await act(async()=>f.current.retry());assert.equal(f.state.runs.length,1);
});
