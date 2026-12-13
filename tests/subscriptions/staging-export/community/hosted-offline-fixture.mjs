// TEST ONLY: reproduced v5 data plus synthetic Auth in disposable PostgreSQL.
import {existingV4,INPUT} from '../billing/hosted-offline-fixture.mjs';
import {buildBillingHostedPacket} from '../../../../scripts/prepare-staging-billing-hosted.mjs';
import {fingerprintsQuery} from './hosted-model.mjs';
export {INPUT};
export async function existingV5(){
 const {db,baseline:oldBaseline,options}=await existingV4();
 try{
  await db.exec(buildBillingHostedPacket(INPUT,oldBaseline,'b'.repeat(40),options).sql);
  const legacy={};
  for(const [a,id] of Object.entries(INPUT.actorIds))legacy[a]={
   church:(await db.query("select jsonb_build_object('name',name,'city',city,'website',website,'created_at',created_at,'source',source) r from public.church_profiles where user_id=$1",[id])).rows[0].r,
   sermon:(await db.query("select jsonb_build_object('date',date,'speaker',speaker,'title',title,'passage',passage,'series',series,'created_at',created_at) r from public.sermons where user_id=$1",[id])).rows[0].r,
  };
  const baseline={capturedAtUtc:new Date().toISOString(),fingerprints:(await db.query(fingerprintsQuery())).rows,legacy,catalogMatched:true,catalogObservedAtUtc:new Date().toISOString(),catalogSourceSha256:'bc5de9877e47042cf9e5a531ab38214de6f67142364cd94c87328aef3060cd60'};
  return {db,baseline,options};
 }catch(e){await db.close();throw e;}
}
