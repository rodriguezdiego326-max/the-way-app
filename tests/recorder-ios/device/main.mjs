import {createClient} from '@supabase/supabase-js';
import {sermonRecorderNative as native} from '@/lib/sermonRecorderNative';
import {removeTemporaryCloudAudio} from '@/lib/transcriptionTempCleanup';
import {exercise,origin} from './exercise.mjs';
const el=id=>document.getElementById(id);
const show=(step,title,detail)=>{
  el('step').textContent=step;
  el('title').textContent=title;
  el('detail').textContent=detail;
};
el('version').textContent='Build '+__BUILD__+' • '+__SOURCE__.slice(0,7);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function ready(){
  const {original}=await native.probe({prepare:true});
  if(!original)throw Error();
  const {token,parts}=await native.prepareTranscriptionParts({fileName:'probe.m4a'});
  try{if(parts.length!==1 || (await native.probe({token,comparison:'AA=='})).matches)throw Error();}
  finally{await native.cleanupTranscriptionParts({token});}
  const after=await native.probe({token});
  if(!after.removed||!after.original)throw Error();
  await native.probe({stage:'device_ready'});
  show('LIVE STORAGE','Check the recorder','Wait for the staging test window. Then enter the synthetic Account A password. Keep Staging open.');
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
        if(new URL(url).origin!==origin)throw Error();
        const controller=new AbortController();
        const timer=setTimeout(()=>controller.abort(),20000);
        return fetch(url,{...options,cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal}).finally(()=>clearTimeout(timer));
      }}});
    const result=exercise(client,native,__KEY__,input.value,stage,removeTemporaryCloudAudio,pause);
    input.value='';
    const bytes=await result;
    show('PASS • SIGNED OUT','Storage check passed',bytes+' bytes matched. Cancellation, late upload protection and cleanup passed. Send a screenshot of this result.');
  }catch{
    show('STOPPED',phase+' incomplete','Send a screenshot of this screen. Wait for staging cleanup verification before retrying.');
  }finally{input.value='';}
};
