import {exportTrial} from '../../release-host/current-family-fixtures.mjs';
// TEST ONLY: in-memory PostgreSQL, synthetic Auth and fixture inserts. Never hosted.
import assert from 'node:assert/strict';
import {openHostedFixture,INPUT,packet,target,sessionId} from '../hosted/offline-fixture.mjs';
import {buildFixture} from '../hosted/model.mjs';
import {buildPersonalExportSchema,project,purpose} from '../../../../scripts/assemble-staging-personal-export.mjs';
import {personalRows,specs} from './synthetic-fixture.mjs';
export async function openPersonalFixture({seed=true,currentLedger=false}={}){
 const db=await openHostedFixture({currentLedger});
 try{
  if(currentLedger)await db.transaction(tx=>tx.exec(target+exportTrial(packet).body));
  else await db.exec(target.replaceAll('SET LOCAL','SET')+packet.sql);
  await db.exec(`SET solapath.staging_project='${project}';SET solapath.staging_purpose='${purpose}';`+buildPersonalExportSchema().sql);
  if(seed){
   const old=buildFixture(INPUT);
   for(const [index,label] of ['A','B','C'].entries()){
    const actor=INPUT.actorIds[label],family=old.recordId('family_profiles',label==='C'?'A':label);
    const parents=Object.fromEntries(Object.entries(old.perActor[label]).map(([t,rows])=>[t,rows[0]?.id]));
    const rows=personalRows(actor,family,index,parents);
    for(const [table,list] of Object.entries(rows)){
     if(table==='walks')continue; // Already seeded by the historical fixture.
     if(table==='catechism_progress'&&label==='C')continue; // C shares A's row.
     const columns=(await db.query('select column_name from information_schema.columns where table_schema=$1 and table_name=$2',['public',table])).rows.map(r=>r.column_name);
     for(const row of list){
      const keys=Object.keys(row).filter(k=>columns.includes(k));
      const values=keys.map(k=>k==='coaching'?JSON.stringify(row[k]):row[k]);
      await db.query(`insert into public.${table}(${keys.join(',')}) values(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,values);
     }
    }
   }
  }
  return db;
 }catch(e){await db.close();throw e;}
}
export async function actorQuery(db,label,query,values=[]){
 return db.transaction(async tx=>{
  await tx.exec('SET LOCAL ROLE authenticated');
  await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[INPUT.actorIds[label],JSON.stringify({session_id:sessionId(label)})]);
  return tx.query(query,values);
 });
}
export async function startSyntheticSession(db,label){await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sessionId(label),INPUT.actorIds[label]]);}
export function usePersonalSqlAdapter(db,label,{pageCap=37}={}){
 const actor=INPUT.actorIds[label],queries=[];
 const ordinary={profiles:'id',memories:'user_id',prayers:'user_id',walk_reflections:'user_id',ask_conversations:'user_id',ask_messages:'user_id',family_profiles:'id',family_members:'family_profile_id',family_walks:'family_profile_id',family_prayers:'family_profile_id',reach_people:'user_id',reach_conversations:'user_id',sermon_notes:'profile_id',legacy_events:'profile_id',legacy_life_seasons:'profile_id',legacy_letters:'profile_id',legacy_milestones:'profile_id',legacy_testimony:'profile_id',legacy_scripture_refs:'profile_id',legacy_year_reviews:'profile_id',family_account_memberships:'profile_id'};
 const api={auth:{
  getSession:async()=>({data:{session:{user:{id:actor},access_token:'offline-'+sessionId(label)}},error:null}),
  getUser:async()=>({data:{user:{id:actor}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},from(table){
  const spec=specs[table],owner=spec?.owner??ordinary[table],key=spec?.key??'id';assert.ok(owner);const q={table};
  return {select(selection,options){const expected=table==='family_account_memberships'?'id,profile_id,family_profile_id,role':spec?[...new Set([key,owner,...Object.keys(spec.fields)])].join(','):'*';assert.equal(selection,expected);assert.deepEqual(options,{count:'exact'});q.selection=selection;return this;},
   eq(column,value){assert.equal(column,owner);q.value=value;return this;},order(column){assert.equal(column,key);return this;},range(from,to){assert.equal(to-from,249);q.offset=from;return this;},
   async abortSignal(signal){assert.equal(signal.aborted,false);queries.push(q);
    try{const count=await actorQuery(db,label,`select count(*)::int n from public.${table} where ${owner}=$1`,[q.value]);
     const result=await actorQuery(db,label,`select to_jsonb(t) row from (select ${q.selection} from public.${table} where ${owner}=$1 order by ${key} offset $2 limit $3)t`,[q.value,q.offset,pageCap]);
     return {data:result.rows.map(r=>r.row),count:count.rows[0].n,error:null};
    }catch{return{data:null,count:null,error:{message:'OFFLINE_SQL_FAILURE'}};}
   }};
 }};
 globalThis.__exportApi=api;return {api,queries};
}
