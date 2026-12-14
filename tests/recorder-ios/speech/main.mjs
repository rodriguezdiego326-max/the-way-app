import {registerPlugin} from '@capacitor/core';
import {phrases,matches} from './phrases.mjs';
const native=registerPlugin('SermonRecorder');
const el=id=>document.getElementById(id);
el('version').textContent='Build '+__BUILD__+' • '+__SOURCE__.slice(0,7);
const passed=new Set();
let active=false,serial=0,timer,started=false;
let selected='';
function show(step,title,detail,actions=[]){
  el('step').textContent=step;
  el('title').textContent=title;
  el('detail').textContent=detail;
  el('actions').replaceChildren(...actions.map(([label,run])=>{
    const b=document.createElement('button');
    b.textContent=label;
    b.onclick=()=>{b.disabled=true;run();};
    return b;
  }));
}
const languages={'en-US':'English','es-US':'Español'};
function menu(){
  show('MICROPHONE CHECK','Test a short phrase','Choose a language, then allow Speech Recognition and Microphone. Recording starts only when you tap Record. Use the sample phrase in a quiet place. The app deletes the clip after the check.',
    Object.entries(languages).map(([l,name])=>[name+(passed.has(l)?' ✓':''),()=>begin(l)]));
}
const reasons={busy:'The recorder is busy. Try again.',download:'The Spanish language download did not finish. Check your connection and available storage, then retry.',microphone:'Allow Microphone in Settings for SOLAPATH Staging.',speech:'Allow Speech Recognition in Settings for SOLAPATH Staging.',unsupported:'No compatible local recognizer was found. Check for a Spanish keyboard with Dictation enabled, or try again on an updated iPhone.',unavailable:'Check your on-device language availability and try again.',recognition:'No clear speech was recognized. Wait for the recording prompt before speaking.',timeout:'The check timed out.',cancel:'The check was cancelled.',interrupted:'Keep Staging open during the check.'};
async function stop(reason){
  clearTimeout(timer);
  active=false;
  const id=++serial;
  show('CLEANUP','Removing the clip…','');
  const r=await native.discard().catch(()=>null);
  if(id!==serial)return;
  if(!r?.cleaned)return show('STOPPED','Cleanup incomplete','Close and reopen Staging to retry cleanup.');
  show(started?'STOPPED • CLIP DELETED':'STOPPED • NO RECORDING',started?'Check stopped':'Recording did not start',reasons[reason]||'The recorder could not finish this check.',[['Try again',menu]]);
}
function begin(locale,install=false){
  started=false;
  selected=locale;
  const id=++serial;
  active=true;
  const cancel=['Cancel',()=>stop('cancel')];
  async function step(fn){try{await fn();}catch(e){if(id===serial)await stop(e.code);}}
  function finish(){
    clearTimeout(timer);
    show('TRANSCRIBING', 'Checking the phrase…','Keep Staging open.',[cancel]);
    step(async()=>{
      const r=await native.finish();
      if(id!==serial)return;
      if(!r.cleaned)throw Error();
      active=false;
      if(!matches(locale,r))return show('RETRY • CLIP DELETED','The words differed','Read the exact phrase once at a natural pace. Try again in a quiet room.',[['Try again',menu]]);
      passed.add(locale);
      show('PASS • CLIP DELETED • '+selected,passed.size===2?'Both languages passed':languages[locale]+' passed','The transcript matched the sample phrase. The test recording was removed. Send a screenshot of this result.',passed.size===2?[]:[['Test another language',menu]]);
    });
  }
  function record(){
    show('PREPARING','Wait for the prompt…','');
    step(async()=>{
      await native.start();
      if(id!==serial)return;
      started=true;
      show('● RECORDING',phrases[locale],'Read the phrase aloud. Recording stops automatically after 7 seconds.',[['Finish now',finish],cancel]);
      timer=setTimeout(finish,7000);
    });
  }
  show(install?'APPLE LANGUAGE DATA':'ON-DEVICE SPEECH',install?'Preparing Spanish…':'Checking language…',install?'Keep Staging open. Apple may download speech data. No audio is sent.':'Allow Speech Recognition and Microphone if asked. No recording has started.',[cancel]);
  step(async()=>{
    const r=await native.authorize({locale,install});
    if(id!==serial)return;
    if(!r?.locale || r.locale.split('-')[0]!==locale.split('-')[0])throw {code:'unsupported'};
    selected=r.locale;
    if(r.installRequired){
      if(locale!=='es-US'||install)throw {code:'download'};
      show('ESPAÑOL • '+selected,'Prepare Spanish','This iPhone needs Spanish speech data from Apple. The download uses storage and may use cellular data. Wi-Fi is recommended. No recording has started.',[['Download Spanish',()=>begin(locale,true)],cancel]);
      return;
    }
    if(!['model','local'].includes(r.mode))throw {code:'unsupported'};
    show('READY • '+selected,phrases[locale],'Tap Record and read this phrase when you see Recording.',[['Record',record],cancel]);
  });
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&active)stop('interrupted');});
native.ready().then(r=>{if(!r.cleaned)throw Error();menu();}).catch(()=>show('STOPPED','Setup incomplete','Close and reopen Staging to retry cleanup.'));
