import {execFileSync as run} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {sermons,seconds,maxBytes} from './fixtures.mjs';
import {check} from '../cloud/fixtures.mjs';

export function boundedRate(rate,actual,target){
 check(Number.isFinite(rate)&&Number.isFinite(actual)&&actual>0&&Number.isFinite(target)&&target>0);
 return Math.max(80,Math.min(250,Math.round(rate*actual/target)));
}

export function timingStep(rate,actual,min,max,low=80,high=250){
 check(Number.isInteger(rate)&&Number.isFinite(actual)&&actual>0&&Number.isFinite(min)&&Number.isFinite(max)
  &&min>0&&max>=min&&Number.isInteger(low)&&Number.isInteger(high)&&low>=80&&high<=250&&low<=high
  &&rate>=low&&rate<=high);
 if(actual>=min&&actual<=max)return {done:true,rate,low,high};
 if(actual>max)low=Math.max(low,rate+1);else high=Math.min(high,rate-1);
 if(low>high)return null;
 const target=(min+max)/2;
 let next=boundedRate(rate,actual,target);
 if(next<low||next>high)next=Math.floor((low+high)/2);
 return {done:false,rate:next,low,high};
}

export function synthesize(destination){
 const cwd=mkdtempSync(tmpdir()+'/staging-longform-');
 const call=(cmd,args)=>run('/usr/bin/'+cmd,args,{cwd,encoding:'utf8',timeout:180000});
 const duration=file=>Number(call('afinfo',[file]).match(/estimated duration:\s*([\d.]+)/i)?.[1]);
 try{
  const bytes=Buffer.alloc(44+seconds*16000*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(16000,24);bytes.writeUInt32LE(32000,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(bytes.length-44,40);
  writeFileSync(cwd+'/silence.wav',bytes);
  call('swiftc',[resolve('tests/recorder-ios/longform/Compose.swift'),'-o',cwd+'/compose']);
  const voices=call('say',['-v','?']).split('\n').map(l=>l.match(/^(.+?)\s+(en|es)_\w+\s+#/));
  return sermons.map(f=>{
   const candidates=voices.filter(m=>m?.[2]===f.lang).slice(0,8);check(candidates.length);
   let timings,selected;
   for(const voice of candidates){
    const measured={};let complete=true;
    for(const [name,min,max] of [['opening',345,356],['seam',3,5.8],['closing',20,26.8]]){
     let state={done:false,rate:150,low:80,high:250},d;
     for(let attempt=0;attempt<9&&!state.done;attempt++){
      call('say',['-v',voice[1],'-r',String(state.rate),'-o',name+'.aiff',f[name]]);
      d=duration(name+'.aiff');
      state=timingStep(state.rate,d,min,max,state.low,state.high);
      if(!state)break;
     }
     if(!state?.done){complete=false;break;}
     measured[name]=d;
    }
    if(complete){selected=voice;timings=measured;break;}
   }
   check(selected&&timings);
   rmSync(cwd+'/source.m4a',{force:true});
   rmSync(cwd+'/sample.m4a',{force:true});
   run(cwd+'/compose',[],{cwd,timeout:180000,stdio:'pipe'});
   call('afconvert',['-f','m4af','-d','aac','-b','48000','-c','1','source.m4a','sample.m4a']);
   const audio=readFileSync(cwd+'/sample.m4a'),length=duration('sample.m4a');
   check(Math.abs(length-seconds)<=.05&&audio.length>1024&&audio.length<=maxBytes);
   copyFileSync(cwd+'/sample.m4a',destination+'/sample-'+f.lang+'.m4a');
   return {lang:f.lang,id:f.id,seconds:length,size:audio.length,hash:createHash('sha256').update(audio).digest('hex'),timings};
  });
 }finally{rmSync(cwd,{recursive:true,force:true});}
}
