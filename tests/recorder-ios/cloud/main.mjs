import {createClient} from '@supabase/supabase-js';
import {sermonRecorderNative as native} from '@/lib/sermonRecorderNative';
import {origin,allowed,check} from './fixtures.mjs';
import {exercise} from './multipart-run.mjs';
import {sermons} from './multipart.mjs';
const el=id=>document.getElementById(id);
const show=(step,title,detail)=>{
  el('step').textContent=step;
  el('title').textContent=title;
  el('detail').textContent=detail;
};
el('version').textContent='Build '+__BUILD__+' • '+__SOURCE__.slice(0,7);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function ready(){
  for(const fileName of sermons.map(f=>f.id)){
    const {token,parts}=await native.prepareTranscriptionParts({fileName});
    try{check(parts.length===2&&parts.every((p,i)=>p.partIndex===i&&p.sizeBytes>0&&p.sizeBytes<=524288));}
    finally{await native.cleanupTranscriptionParts({token});}
    check((await native.probe({token})).removed);
  }
  await native.probe({stage:'device_ready'});
  show('BILINGUAL TEST','Check multipart audio','Wait for the test window. Enter the Account A test password to send four generated sermon segments to OpenAI through staging. Keep this screen open.');
  el('controls').hidden=false;
}
ready().catch(()=>show('STOPPED','Audio setup failed','Close and reopen Staging before trying again.'));
el('run').onclick=async()=>{
  const input=el('password');
  if(!input.value)return;
  el('controls').hidden=true;
  let phase='Setup';
  const stage=name=>{phase=name;show('RUNNING',name,'Keep Staging open until the final result appears.');};
  try{
    const client=createClient(origin,__KEY__,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
      global:{fetch:(url,options)=>{
        if(!allowed(url))throw Error();
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),95000);
        return fetch(url,{...options,cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal}).finally(()=>clearTimeout(timer));
      }}});
    const result=exercise(client,native,input.value,stage,pause);
    input.value='';
    await result;
    show('PASS • SIGNED OUT','Both languages passed','Both sermons matched. Overlap, retry and cleanup passed. Send a screenshot of this result.');
  }catch{
    show('STOPPED',phase+' incomplete','Send a screenshot of this screen. Wait for staging cleanup verification before retrying.');
  }finally{input.value='';}
};
