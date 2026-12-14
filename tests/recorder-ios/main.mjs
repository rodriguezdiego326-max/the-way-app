import {App} from '@capacitor/app';
import {sermonRecorderNative as native} from '@/lib/sermonRecorderNative';
import {createTranscriptionJob, runTranscriptionJob, cancelTranscriptionJob, TranscriptionCancelledError} from '@/lib/sermonTranscription';
import {watchAudioCleanup} from '@/lib/watchAudioCleanup';
import {exportCleanupQueue} from '@/lib/transcriptionCleanupQueue';
import {owner, peer, state} from './backend.mjs';

const prefix='solapath.recorderProbe.'+__SOURCE__+'.';
const store=window.localStorage;
const key=prefix+'phase';
const showBuild=(number)=>{ document.getElementById('version').textContent='Build '+number+' • '+__SOURCE__.slice(0,7); };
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
  const [step,title,detail] = ({
    awaiting_restart:['1 OF 3','Close and reopen Staging','Swipe up and pause to open the app switcher. Swipe SOLAPATH Staging away, then reopen it from your Home Screen.'],
    awaiting_resume:['2 OF 3','Return to your Home Screen','Leave Staging open in the background for a few seconds, then tap its icon to return.'],
    passed:['3 OF 3 • PASS','Recorder check passed','Cancellation, retry, account switching and cleanup passed. The original test audio stayed intact. Send a screenshot of this screen.']
  })[stage] || ['CHECK INCOMPLETE','Please share this screen','The check stopped at '+stage.replace('failed_','')+'.'];
  for(const [name,value] of Object.entries({step,title,detail})) document.getElementById(name).textContent=value;
  await native.probe({stage});
}
async function run() {
  showBuild((await App.getInfo()).build);
  if(store.getItem(key)==='passed') { await report('passed'); return; }
  if (store.getItem(key) === 'armed') {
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
    while(!resumed) await sleep(200);
    await waitFor(()=>!queue(owner).length);
    stop();
    await handle.remove();
    check(!state.unsafe && !state.files.size && (await native.probe({})).original);
    store.setItem(key,'passed');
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
  store.setItem(key,'armed');
  await report('awaiting_restart');
}
run().catch(()=>report('failed_'+phase));
