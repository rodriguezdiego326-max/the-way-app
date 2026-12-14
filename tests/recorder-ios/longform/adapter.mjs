import {actor,bucket,check} from '../cloud/fixtures.mjs';
import {sermons,matches} from './fixtures.mjs';
export let saved;
export function saveSermonTranscript(t){saved=t;}
export function deleteSermonTranscript(){saved=undefined;}
export let supabase;
export function bind(client,interrupt){
 const tables={sermon_transcripts:'a17_probe_jobs',sermon_transcript_parts:'a17_probe_parts'};
 const dispatched=new Map();
 supabase={auth:client.auth,storage:client.storage,from(name){
  check(Object.hasOwn(tables,name));return client.from(tables[name]);
 },functions:{async invoke(name,{body}){
  const {jobId:id,partIndex:i,partCount,storagePath}=body;
  const sermon=sermons.find(f=>f.id===id);
  check(sermon&&name==='transcribe-sermon-part'&&partCount===2&&(i===0||i===1));
  const key=id+':'+i,previous=dispatched.get(id+':0');
  check(!dispatched.has(key)&&body.recordingId==='test-'+id&&storagePath===actor+'/'+id+'/part-'+i+'.m4a');
  check(i===0?!body.previousTail:previous&&body.previousTail===previous.slice(-300));
  const list=async()=>{
   const r=await client.storage.from(bucket).list(actor+'/'+id);
   check(!r.error);return r.data.map(x=>x.name).sort().join(',');
  };
  check(await list()===(i?'part-1.m4a':'part-0.m4a,part-1.m4a'));
  if(interrupt(id,i))return {error:Error('Intentional pre-dispatch interruption')};
  dispatched.set(key,null);
  // Send only the known synthetic boundary as context. Never forward free-form text.
  const response=await client.functions.invoke('a17-direct-speech',{body:{...body,previousTail:i?sermon.seam:''}});
  const data=response.data;
  check(!response.error&&data.providerStatus===200&&data.reused===false&&data.partIndex===i&&matches(data.text,sermon.parts[i]));
  const part=await client.from(tables.sermon_transcript_parts).select('text').eq('job_id',id).eq('part_index',i).single();
  check(!part.error&&part.data.text===data.text&&await list()===(i?'':'part-1.m4a'));
  dispatched.set(key,data.text);
  return response;
 }}};
 return dispatched;
}
