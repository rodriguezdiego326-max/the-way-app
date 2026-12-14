import {actor,check} from '../cloud/fixtures.mjs';
import {sermons,maxBytes} from './fixtures.mjs';
import {sermons as previous} from '../cloud/multipart.mjs';
import {deviceSQL as baseSQL,retireSQL as baseRetire} from '../cloud/multipart-window.mjs';
import {render} from '../../subscriptions/transcription-cleanup/hosted/direct-edge.mjs';
import {validAudio} from './audio-guard.mjs';
function replace(s,needle,value){check(s.split(needle).length===2);return s.replace(needle,()=>value);}
export function deviceSQL(){
 let sql=baseSQL();
 for(const [i,f] of previous.entries())sql=replace(sql,f.id,sermons[i].id);
 return replace(sql,'file_size_limit=524288','file_size_limit='+maxBytes);
}
export function retireSQL(){return replace(baseRetire(),'file_size_limit=524288','file_size_limit='+maxBytes);}
export function deviceWindow(expiry,receipt,commit){
 check(receipt.signedInternalOnly===true&&receipt.generatedAudioOnly===true&&receipt.nativeSplitting===true&&
  receipt.buildNumber>=333&&receipt.bundleId==='com.rfgforge.solapath.staging'&&receipt.sourceCommit===commit&&
  /^[a-f0-9]{40}$/.test(commit)&&receipt.longform?.length===2);
 const allow={},seen=new Set();
 for(const [i,f] of sermons.entries()){
  const row=receipt.longform[i];
  check(row.id===f.id&&row.lang===f.lang&&Math.abs(row.seconds-390)<=.05&&row.size>1024&&row.size<=maxBytes&&
   /^[a-f0-9]{64}$/.test(row.hash)&&!seen.has(row.hash)&&row.timings?.opening>=345&&row.timings.opening<=356&&
   row.timings.seam>=3&&row.timings.seam<=5.8&&row.timings.closing>=20&&row.timings.closing<=26.8);
  seen.add(row.hash);allow[f.id]=f.seam;
 }
 let edge=render(expiry);
 const start=edge.indexOf('const allowed: Record'),end=edge.indexOf('// A job may close',start);
 check(start>0&&end>start);
 edge=edge.slice(0,start)+`const allowed: Record<string,string> = ${JSON.stringify(allow)};
    if (!input || user.id!=="${actor}" || input.partCount!==2 || ![0,1].includes(input.partIndex) ||
        !allowed[input.jobId] || input.previousTail!==(input.partIndex?allowed[input.jobId]:"") ||
        input.recordingId!=="test-"+input.jobId) return json({error:"fixture"},400);
    `+edge.slice(end);
 edge=replace(edge,'digest!==allowed[input.jobId]','!validAudio(bytes,input.partIndex)');
 edge=replace(edge,'insert({job:input.jobId})','insert({job:input.jobId,part_index:input.partIndex})');
 edge=replace(edge,'MAX_PART_BYTES = 65536','MAX_PART_BYTES = '+maxBytes);
 edge=replace(edge,'OPENAI_TIMEOUT_MS = 30000','OPENAI_TIMEOUT_MS = 110000');
 // Keep the proven app provider path; pin the SDK used by this repository.
 edge=replace(edge,'npm:@supabase/supabase-js@2','npm:@supabase/supabase-js@2.57.4');
 edge='// @ts-nocheck\n'+validAudio.toString()+'\n'+edge;
 const close=new Date(expiry).toISOString(),open=new Date(Math.min(Date.now()+180000,Date.parse(close))).toISOString();
 return {edge,sql:deviceSQL().replace('__OPEN_UNTIL__',open).replace('__CLOSE_AT__',close)};
}
