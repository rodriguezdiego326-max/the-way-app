// Use only the signed-in disposable export actors, after the export assertions.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {personalRows,specs} from '../staging-export/personal/synthetic-fixture.mjs';

export async function exerciseRetrieval({sql,origin,actorIds,sessions,fixture}){
 assert.equal(origin,'http://127.0.0.1:54321');
 const report=sql(readFileSync(new URL('memory-readiness.sql',import.meta.url),'utf8')).split('\n');
 assert.equal(report.length,9);
 assert.ok(report.every(row=>row.includes('|test_signed_in|')), 'unexpected memory column or role');
 // Local throwaway database only. The customer host must install this RPC
 // with the reviewed closure/session pair before delivering the new Edge.
 sql('begin;'+readFileSync(new URL('customer-closure/memory-active.sql',import.meta.url),'utf8')+
  "notify pgrst,'reload schema';commit;");
 await delay(1500);
 const recall=async(label,question)=>{
  const {data,error}=await sessions[label].functions.invoke('memory-retrieval',
   {body:{question,user_id:actorIds[label==='A'?'B':'A']}});
  if(error)throw Error('local recall request failed: '+error.context?.status);
  assert.equal(data.error,undefined);
  assert.ok(Array.isArray(data.evidence));
  return data.evidence;
 };
 const ids={};
 for(const [index,label] of ['A','B'].entries()){
  const user=actorIds[label],records=personalRows(user,null,index);
  ids[label]=new Set(['prayers','walks','ask_conversations'].map(table=>fixture.perActor[label][table][0].id));
  for(const table of ['bible_bookmarks','bible_notes','bible_reading_history','bible_highlights']){
   const row=records[table][0];
   ids[label].add(row.id);
   const cols=[specs[table].owner,...Object.keys(specs[table].fields)].join(',');
   sql("insert into public."+table+"("+cols+") select "+cols+" from jsonb_populate_record(null::public."+table+",'"+JSON.stringify(row).replaceAll("'","''")+"'::jsonb)");
  }
  sql(`update public.prayers set title='Patience paciencia ${label}', description='never-include-${label}' where user_id='${user}';
   update public.ask_conversations set title='Psalms ${label}' where user_id='${user}';
   update public.walks set reading_objective='Psalms ${label}' where user_id='${user}';`);
 }
 assert.deepEqual(await recall('A','Psalms patience'),[]);
 for(const label of ['A','B']){
  const user=actorIds[label];
  sql(`update public.profiles set memory_enabled=true,ai_processing_consent=true,
    ai_processing_consent_at=now(),ai_processing_consent_version='2026-11-05-v1' where id='${user}'`);
  const rows=await recall(label,'Psalms patience');
  assert.deepEqual(new Set(rows.map(row=>row.source_id)),ids[label]);
  assert.equal(rows.length,7);
  assert.ok(!JSON.stringify(rows).includes('never-include'));
  assert.ok(!JSON.stringify(rows).includes('selected_text'));
  // Actual signed-in local session, temporarily expire it without changing
  // its user or profile consent, then restore only the exact prior deadline.
  const sessionInfo=await sessions[label].auth.getSession();
  assert.equal(sessionInfo.error,null);
  const token=sessionInfo.data.session.access_token;
  const sid=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).session_id;
  assert.match(sid,/^[0-9a-f-]{36}$/i);
  const original=sql(`select coalesce(not_after::text,'NULL') from auth.sessions where id='${sid}' and user_id='${user}'`);
  assert.ok(original==='NULL'||/^\d{4}-\d\d-\d\d /.test(original));
  try {
   sql(`update auth.sessions set not_after=now()-interval '1 minute' where id='${sid}' and user_id='${user}'`);
   const response=await sessions[label].functions.invoke('memory-retrieval',{body:{question:'Psalms patience'}});
   if(response.error)assert.ok([401,403].includes(response.error.context?.status));
   else assert.deepEqual(response.data.evidence,[]);
  }finally{
   sql(`update auth.sessions set not_after=${original==='NULL'?'null':"'"+original.replaceAll("'","''")+"'::timestamptz"} where id='${sid}' and user_id='${user}'`);
  }
  assert.deepEqual(new Set((await recall(label,'Psalms patience')).map(row=>row.source_id)),ids[label]);
  assert.deepEqual(await recall(label,'Please help me pray'),[]);
  for(const [q,kind] of [['¿Qué versículo guardé?','bookmark'],['What verse did I save?','bookmark'],
   ['¿Qué oración sobre paciencia?','prayer'],['Prayer for patience','prayer']]){
   const result=await recall(label,q);
   assert.ok(result.some(row=>row.source_type===kind));
   assert.ok(result.every(row=>ids[label].has(row.source_id)));
  }
  sql(`update public.profiles set ai_processing_consent=false,ai_processing_consent_at=null,ai_processing_consent_version=null where id='${user}'`);
  assert.deepEqual(await recall(label,'Psalms patience'),[]);
 }
 console.log('PASS real local Auth and Edge retrieval across seven sources, two accounts, both languages, opt-out and withdrawal');
}
