// Use the exact signed archive's verification.json after reviewing its source and contents.
import {readFileSync} from 'node:fs';
import {actor,clips,check} from './fixtures.mjs';
import {sermons} from './multipart.mjs';
import {render} from '../../subscriptions/transcription-cleanup/hosted/direct-edge.mjs';
function replace(s,needle,value){
 check(s.split(needle).length===2);
 return s.replace(needle,()=>value);
}
export function deviceSQL(){
 let s=readFileSync(new URL('../../subscriptions/transcription-cleanup/hosted/direct-install.sql',import.meta.url),'utf8');
 for(const [i,f] of clips.entries())s=replace(s,f.id,sermons[i].id);
 s=replace(s,"||'/part-0.m4a'","||'/part-'||substring(name from '/part-([01])[.]m4a$')||'.m4a'");
 s=replace(s,'(job uuid primary key)','(job uuid not null, part_index integer not null check (part_index in (0,1)), primary key(job,part_index))');
 s=replace(s,'select,insert(job)','select,insert(job,part_index)');
 return replace(s,'file_size_limit=65536','file_size_limit=524288');
}
export function retireSQL(){
 return replace(readFileSync(new URL('../../subscriptions/transcription-cleanup/hosted/direct-retire.sql',import.meta.url),'utf8'),'file_size_limit=65536','file_size_limit=524288');
}
export function deviceWindow(expiry,receipt,commit){
 check(receipt.signedInternalOnly===true&&receipt.generatedAudioOnly===true&&receipt.buildNumber>=326&&
  receipt.bundleId==='com.rfgforge.solapath.staging'&&receipt.sourceCommit===commit&&/^[a-f0-9]{40}$/.test(commit));
 check(receipt.multipart.length===2);
 const allow={},seen=new Set();
 for(const [i,f] of sermons.entries()){
  const row=receipt.multipart[i];
  check(f.id===row.id&&row.lang===f.lang&&row.parts.length===2);
  allow[f.id]=row.parts.map((p,index)=>{
   check(p.seconds>10&&p.seconds<=75&&p.size>1024&&p.size<=524288&&/^[a-f0-9]{64}$/.test(p.hash)&&!seen.has(p.hash));
   seen.add(p.hash);
   return {hash:p.hash,tail:index?f.seam:''};
  });
 }
 let edge=render(expiry);
 const start=edge.indexOf('const allowed: Record'),end=edge.indexOf('// A job may close',start);
 check(start>0&&end>start);
 edge=edge.slice(0,start)+`const allowed: Record<string,{hash:string,tail:string}[]> = ${JSON.stringify(allow)};
    if (!input || user.id!=="${actor}" || input.partCount!==2 || !allowed[input.jobId] ||
        input.previousTail!==allowed[input.jobId][input.partIndex].tail ||
        input.recordingId!=="test-"+input.jobId) return json({error:"fixture"},400);
    `+edge.slice(end);
 edge=replace(edge,'digest!==allowed[input.jobId]','digest!==allowed[input.jobId][input.partIndex].hash');
 edge=replace(edge,'insert({job:input.jobId})','insert({job:input.jobId,part_index:input.partIndex})');
 edge=replace(edge,'MAX_PART_BYTES = 65536','MAX_PART_BYTES = 524288');
 edge=replace(edge,'OPENAI_TIMEOUT_MS = 30000','OPENAI_TIMEOUT_MS = 60000');
 const close=new Date(expiry).toISOString();
 const open=new Date(Math.min(Date.now()+180000,Date.parse(close))).toISOString();
 return {edge,sql:deviceSQL().replace('__OPEN_UNTIL__',open).replace('__CLOSE_AT__',close)};
}
