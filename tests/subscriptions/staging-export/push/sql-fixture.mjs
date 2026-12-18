// TEST ONLY: local PostgreSQL and synthetic rows; no network or hosted writes.
import {openPersonalFixture,actorQuery,startSyntheticSession,usePersonalSqlAdapter} from '../personal/sql-fixture.mjs';
import {INPUT} from '../hosted/offline-fixture.mjs';
import {buildPushExportSchema,project,purpose} from '../../../../scripts/assemble-staging-push-export.mjs';
export {actorQuery,startSyntheticSession,INPUT};
export const packet=buildPushExportSchema();
export const target=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';`;
export const deviceId=i=>`30000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`;
export const installationId=i=>`40000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`;
export const deliveryId=i=>`50000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`;
export const stamp='2026-12-12T00:00:00Z';
export const secret='SYNTHETIC_PUSH_PRIVATE_SENTINEL';
export async function openPushFixture({seed=true,currentLedger=false}={}){
 const db=await openPersonalFixture({currentLedger});
 try{
  await db.transaction(tx=>tx.exec(target+packet.body));
  if(seed)await seedPush(db);
  return db;
 }catch(e){await db.close();throw e;}
}
export async function seedPush(db){
 const notices=[];
 for(const [i,label] of ['A','B','C'].entries()){
  const actor=INPUT.actorIds[label];
  notices.push((await db.query('select id from public.activity_notifications where recipient_profile_id=$1',[actor])).rows[0].id);
  await db.query(`insert into public.push_devices(id,profile_id,installation_id,token,environment,app_build,created_at,updated_at,last_registered_at,last_error_code)
   values($1,$2,$3,$4,'production',$5,$6,$6,$6,$7)`,[deviceId(i),actor,installationId(i),'abc'[i].repeat(64),296+i,stamp,secret]);
  await db.query(`insert into public.push_deliveries(id,activity_notification_id,push_device_id,status,attempt_count,apns_id,last_error_code,created_at,updated_at)
   values($1,$2,$3,'sent',1,$4,$5,$6,$6)`,[deliveryId(i),notices[i],deviceId(i),installationId(i),secret,stamp]);
 }
 // Deliberately inconsistent but FK-valid service rows. Either ownership join
 // alone would leak them; the projection must require both to match the actor.
 for(const [i,notice,device] of [[3,0,1],[4,1,0]])await db.query(`insert into public.push_deliveries(id,activity_notification_id,push_device_id,status,created_at,updated_at)
  values($1,$2,$3,'failed',$4,$4)`,[deliveryId(i),notices[notice],deviceId(device),stamp]);
}
export function usePushSqlAdapter(db,label){
 const {api,queries}=usePersonalSqlAdapter(db,label);
 const calls=[];
 api.rpc=(name,args)=>({async abortSignal(signal){
  calls.push({name,args,signal});
  if(name!=='export_my_push_records_v1'||Object.keys(args).length||signal.aborted)throw Error('unexpected_rpc');
  try{return {data:(await actorQuery(db,label,'select public.export_my_push_records_v1() result')).rows[0].result,error:null};}
  catch{return {data:null,error:{message:secret}};}
 }});
 return {api,queries,calls};
}
