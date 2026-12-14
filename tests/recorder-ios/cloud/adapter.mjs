import {actor,bucket,cancelId,clips,check} from './fixtures.mjs';
export let saved;
export function saveSermonTranscript(t){saved=t;}
export function deleteSermonTranscript(){saved=undefined;}
export let supabase;
export function bind(client,intercept){
 const tables={sermon_transcripts:'a17_probe_jobs',sermon_transcript_parts:'a17_probe_parts'};
 const dispatched=new Set();
 supabase={auth:client.auth,storage:client.storage,from(name){
  check(Object.hasOwn(tables,name));return client.from(tables[name]);
 },functions:{async invoke(name,{body}){
  const id=body.jobId;
  check(name==='transcribe-sermon-part'&&body.storagePath===actor+'/'+id+'/part-0.m4a'&&body.partCount===1&&body.partIndex===0&&!body.previousTail);
  check(body.recordingId==='test-'+id&&(id===cancelId||clips.some(f=>f.id===id))&&!dispatched.has(id));
  const listed=await client.storage.from(bucket).list(actor+'/'+id);
  check(!listed.error&&listed.data.length===1&&listed.data[0].name==='part-0.m4a');
  const stopped=await intercept(id);
  if(stopped)return {error:Error('Intentional pre-dispatch interruption')};
  check(id!==cancelId&&!dispatched.has(id));dispatched.add(id);
  const response=await client.functions.invoke('a17-direct-speech',{body});
  const data=response.data;
  check(!response.error&&data.providerStatus===200&&data.reused===false);
  const part=await client.from(tables.sermon_transcript_parts).select('text').eq('job_id',id).single();
  check(!part.error&&part.data.text===data.text);
  const after=await client.storage.from(bucket).list(actor+'/'+id);
  check(!after.error&&after.data.length===0);
  return response;
 }}};
 return dispatched;
}
