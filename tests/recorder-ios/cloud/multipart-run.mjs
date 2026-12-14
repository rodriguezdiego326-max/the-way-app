import {createTranscriptionJob,runTranscriptionJob,cancelTranscriptionJob} from '@/lib/sermonTranscription';
import {actor,bucket,check} from './fixtures.mjs';
import {sermons,verifyJoin} from './multipart.mjs';
import {bind,saved,deleteSermonTranscript} from './multipart-adapter.mjs';
export async function exercise(client,native,password,stage,pause){
 const store=client.storage.from(bucket);
 const read=async req=>{const r=await req;check(!r.error);return r.data;};
 const empty=async(id,count)=>{
  check((await read(store.list(actor+'/'+id))).length===0);
  for(const table of ['a17_probe_jobs','a17_probe_parts'])
   check((await read(client.from(table).select('id').eq('recording_id','test-'+id))).length===0);
  const rows=await read(client.from('a17_direct_slots').select('part_index').eq('job',id));
  check(rows.length===count&&(!count||rows.map(r=>r.part_index).sort().join(',')==='0,1'));
 };
 let authenticated=false,job,interrupted=false;
 const sent=bind(client,(id,index)=>{
  check(job.jobId===id);
  if(id!==sermons[0].id||index!==1||interrupted)return false;
  interrupted=true;return true;
 });
 try{
  stage('Signing in');
  const login=await client.auth.signInWithPassword({email:'solapath-qualification-v2-a17-a@example.invalid',password});
  password='';
  authenticated=!!login.data?.session;
  check(authenticated&&!login.error&&login.data.user.id===actor&&(await read(client.auth.getUser())).user.id===actor);
  stage('Checking access');
  for(const f of sermons)await empty(f.id,0);
  for(const f of sermons){
   job={...createTranscriptionJob('test-'+f.id),jobId:f.id};
   const run=()=>runTranscriptionJob(job,f.id,p=>{
    if(p.stage==='transcribing')stage((f.lang==='en'?'English':'Spanish')+' • '+p.partIndex+' of 2');
   });
   if(f.lang==='en'){
    let failed=false;
    try{await run();}catch{failed=true;}
    check(failed&&interrupted&&sent.size===1&&job.texts[0]===sent.get(f.id+':0')&&!saved);
    check((await read(store.list(actor+'/'+f.id))).length===0);
    const state=await read(client.from('a17_probe_jobs').select('status').eq('current_job_id',f.id).single());
    check(state.status==='failed');
    stage('Resuming part two');
   }
   const t=await run();
   check(saved?.text===t.text&&job.texts.length===2);
   verifyJoin(t.text,f);
   deleteSermonTranscript();
   check(job.token&&(await native.probe({token:job.token})).removed);
   await empty(f.id,2);job=null;
  }
  stage('Verifying cleanup');
  await pause(10000);
  for(const f of sermons)await empty(f.id,2);
  check(sent.size===4&&!saved);
 }finally{
  deleteSermonTranscript();
  try{if(job)await cancelTranscriptionJob(job);}
  finally{if(authenticated)check(!(await client.auth.signOut({scope:'local'})).error);}
 }
}
