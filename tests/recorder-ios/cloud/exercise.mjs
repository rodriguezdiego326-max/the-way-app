import {createTranscriptionJob,runTranscriptionJob,cancelTranscriptionJob,TranscriptionCancelledError} from '@/lib/sermonTranscription';
import {actor,bucket,cancelId,clips,check} from './fixtures.mjs';
import {bind,saved,deleteSermonTranscript} from './adapter.mjs';
export async function exercise(client,native,password,stage,pause){
 const store=client.storage.from(bucket);
 const read=async request=>{const response=await request;check(!response.error);return response.data;};
 const ids=[cancelId,...clips.map(f=>f.id)];
 const empty=async(id,used)=>{
  check((await read(store.list(actor+'/'+id))).length===0);
  for(const table of ['a17_probe_jobs','a17_probe_parts'])
   check((await read(client.from(table).select('id').eq('recording_id','test-'+id))).length===0);
  check((await read(client.from('a17_direct_slots').select('job').eq('job',id))).length===Number(used));
 };
 let authenticated=false,job,interrupted=false,cancelled=false;
 const sent=bind(client,async id=>{
  check(job.jobId===id);
  if(id===cancelId){await cancelTranscriptionJob(job);cancelled=true;return true;}
  if(id===clips[0].id&&!interrupted){interrupted=true;return true;}
  return false;
 });
 const start=id=>({...createTranscriptionJob('test-'+id),jobId:id});
 const run=()=>runTranscriptionJob(job,job.jobId,()=>{});
 const removed=async()=>check(job.token&&(await native.probe({token:job.token})).removed);
 try{
  stage('Signing in');
  const login=await client.auth.signInWithPassword({email:'solapath-qualification-v2-a17-a@example.invalid',password});
  password='';
  authenticated=!!login.data?.session;
  check(authenticated&&!login.error&&login.data.user.id===actor&&(await read(client.auth.getUser())).user.id===actor);
  stage('Checking access');
  for(const id of ids)await empty(id,false);
  stage('Cancelling an upload');
  job=start(cancelId);
  let error;
  try{await run();}catch(e){error=e;}
  check(error instanceof TranscriptionCancelledError&&cancelled&&!sent.size&&!saved);
  await removed();await empty(cancelId,false);job=null;
  for(const f of clips){
   job=start(f.id);
   if(f===clips[0]){
    stage('Checking retry');
    let failed=false;
    try{await run();}catch{failed=true;}
    check(failed&&interrupted&&!sent.size&&!saved);
    check((await read(store.list(actor+'/'+f.id))).length===0);
    const state=await read(client.from('a17_probe_jobs').select('status').eq('current_job_id',f.id).single());
    check(state.status==='failed');
   }
   stage(f.lang==='en'?'Checking English':'Checking Spanish');
   const t=await run();
   check(sent.has(f.id)&&saved?.text===t.text&&t.text.toLowerCase().normalize('NFC').replace(/[^\p{L}]+/gu,' ').trim()===f.expected);
   deleteSermonTranscript();await removed();await empty(f.id,true);job=null;
  }
  stage('Verifying cleanup');
  await pause(10000);
  for(const id of ids)await empty(id,id!==cancelId);
  check(sent.size===2&&!saved);
 }finally{
  deleteSermonTranscript();
  try{if(job&&!job.cancelled)await cancelTranscriptionJob(job);}
  finally{if(authenticated)check(!(await client.auth.signOut({scope:'local'})).error);}
 }
}
