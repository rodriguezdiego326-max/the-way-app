import {execFileSync as run} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {sermons,seconds,maxBytes} from './fixtures.mjs';
import {check} from '../cloud/fixtures.mjs';

export const timingPlan=Object.freeze([
 Object.freeze(['opening',352,345,356]),
 Object.freeze(['seam',4.8,3,5.8]),
 Object.freeze(['closing',25,20,26.8])
]);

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
   const voice=voices.find(m=>m?.[2]===f.lang);check(voice);
   const timings={};
   for(const [name,target,min,max] of timingPlan){
    call('say',['-v',voice[1],'-r','120','-o',name+'.aiff',f[name]]);
    const raw=duration(name+'.aiff');
    check(Number.isFinite(raw)&&raw>1&&raw<target*3);
    // Compose.swift scales the complete generated utterance, without padding or
    // truncation, to this exact duration before the 390-second source is signed.
    check(target>=min&&target<=max);timings[name]=target;
   }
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
