import {App} from '@capacitor/app';
import {sermonRecorderNative as native} from '@/lib/sermonRecorderNative';
import {createTranscriptionJob, runTranscriptionJob, cancelTranscriptionJob, TranscriptionCancelledError} from '@/lib/sermonTranscription';
import {watchAudioCleanup} from '@/lib/watchAudioCleanup';
import {exportCleanupQueue} from '@/lib/transcriptionCleanupQueue';
import {owner, peer, state} from './backend.mjs';

let phase = 'startup';
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const queue = id => exportCleanupQueue(localStorage,id);
const check = ok => { if (!ok) throw Error(phase); };
async function waitFor(condition) {
  for(let n=0;n<300;n++) {
    if(await condition()) return;
    await sleep(100);
  }
  throw Error(phase);
}
async function report(stage) {
  document.body.textContent = 'SOLAPATH • Offline recorder check • ' + stage;
  await native.probe({stage});
}
async function run() {
  if (localStorage.getItem('resume') === 'armed') {
    phase='relaunch';
    const pending = queue(owner);
    check(pending.length===1 && !queue(peer).length);
    state.files.add(owner+'/'+pending[0].job_id);
    state.user=peer;
    const stopPeer=watchAudioCleanup(peer);
    await sleep(400);
    check(!state.reads && !state.unsafe && queue(owner).length===1);
    stopPeer();
    state.user=owner;
    state.offline=true;
    const stop=watchAudioCleanup(owner);
    await waitFor(()=>state.reads>0);
    check(queue(owner).length===1);
    let inactive=false, resumed=false;
    const handle=await App.addListener('appStateChange',({isActive})=>{
      if(!isActive) { inactive=true; state.offline=false; }
      if(isActive && inactive) resumed=true;
    });
    phase='foreground';
    await report('awaiting_resume');
    await waitFor(()=>resumed && !queue(owner).length);
    stop();
    await handle.remove();
    check(!state.unsafe && !state.files.size && (await native.probe({})).original);
    localStorage.removeItem('resume');
    await report('passed');
    return;
  }
  phase='prepare';
  check(!queue(owner).length && (await native.probe({prepare:true})).original);
  const first=createTranscriptionJob(crypto.randomUUID());
  const start=job=>runTranscriptionJob(job,'probe.m4a',()=>{});
  phase='upload';
  const outcome=start(first).then(()=>false,e=>e instanceof TranscriptionCancelledError);
  await waitFor(async()=> (await native.probe({})).attempts===1);
  phase='cancel';
  state.files.add(owner+'/'+first.jobId);
  await cancelTranscriptionJob(first);
  check(await outcome);
  const after=await native.probe({token:first.token});
  check(after.stopped && after.removed && after.original && after.attempts===1);
  check(!state.saves && !state.files.size && state.deletes===1 && !queue(owner).length);
  phase='retry';
  const second=createTranscriptionJob(crypto.randomUUID());
  state.offline=true;
  state.files.add(owner+'/'+second.jobId);
  await start(second);
  const done=await native.probe({token:second.token});
  check(done.attempts===3 && done.original && done.removed && state.saves===1 && state.deletes===2);
  check(queue(owner).length===1 && queue(owner)[0].job_id===second.jobId && !state.unsafe);
  localStorage.setItem('resume','armed');
  await report('awaiting_restart');
}
run().catch(()=>report('failed_'+phase));
