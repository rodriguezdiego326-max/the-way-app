import {execFileSync as run} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {sermons} from './multipart.mjs';
import {check} from './fixtures.mjs';

export function synthesize(){
 const cwd=mkdtempSync(tmpdir()+'/staging-speech-');
 const call=(cmd,args)=>run('/usr/bin/'+cmd,args,{cwd,encoding:'utf8',timeout:60000});
 try{
  const voices=call('say',['-v','?']).split('\n').map(l=>l.match(/^(.+?)\s+(en|es)_\w+\s+#/));
  return sermons.map(({lang,id,parts})=>{
   const voice=voices.find(m=>m?.[2]===lang);
   check(voice);
   return {lang,id,parts:parts.map((script,i)=>{
    const file=lang+i;
    call('say',['-v',voice[1],'-r','150','-o',file+'.aiff',script]);
    call('afconvert',['-f','m4af','-d','aac','-b','48000',file+'.aiff',file+'.m4a']);
    const bytes=readFileSync(cwd+'/'+file+'.m4a');
    const seconds=Number(call('afinfo',[file+'.m4a']).match(/estimated duration:\s*([\d.]+)/i)?.[1]);
    check(seconds>10&&seconds<=75&&bytes.length>1024&&bytes.length<=524288);
    return {hash:createHash('sha256').update(bytes).digest('hex'),seconds,size:bytes.length,data:bytes.toString('base64')};
   })};
  });
 }finally{rmSync(cwd,{recursive:true,force:true});}
}
