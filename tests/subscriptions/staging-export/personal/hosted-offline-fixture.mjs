// TEST ONLY. Synthetic Auth setup is never imported by the hosted packager.
import {openHostedFixture,packet,target,INPUT} from '../hosted/offline-fixture.mjs';
import {fingerprintQuery} from './hosted-model.mjs';
import {specs} from './synthetic-fixture.mjs';
export {INPUT};
export const record={fixtureNonce:INPUT.nonce,packetReview:packet.manifest};
export async function existingFixture(){
 const db=await openHostedFixture();try{
  await db.exec(target.replaceAll('SET LOCAL','SET')+packet.sql);
  await db.exec("UPDATE auth.users SET last_sign_in_at='2026-12-12T06:00:00Z'");
  return{db,baseline:await captureBaseline(db)};
 }catch(e){await db.close();throw e;}
}
export async function captureBaseline(db){
 const fingerprints=(await db.query(fingerprintQuery())).rows,walks={};
 const fields=Object.keys(specs.walks.fields).filter(k=>k!=='id').join(',');
 for(const [a,id]of Object.entries(INPUT.actorIds))walks[a]=(await db.query(`select to_jsonb(t) row from (select ${fields} from public.walks where user_id=$1)t`,[id])).rows[0].row;
 return{capturedAtUtc:new Date().toISOString(),fingerprints,walks};
}
