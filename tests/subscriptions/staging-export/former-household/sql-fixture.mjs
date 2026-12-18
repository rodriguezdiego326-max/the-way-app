// Synthetic local PostgreSQL fixtures only; never included in a hosted packet.
import {openCommunityFixture,seedCommunity,actorQuery,startSyntheticSession,INPUT} from '../community/sql-fixture.mjs';
import {seedBilling} from '../billing/sql-fixture.mjs';
import {buildFormerHouseholdExportSchema,project,purpose} from '../../../../scripts/assemble-staging-former-household-export.mjs';
export {actorQuery,startSyntheticSession,INPUT};
export const target=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';`;
export const ISSUED='2026-12-10T01:00:00+00:00',ACCEPTED='2026-12-10T01:01:00+00:00';
export const uuid=n=>`80000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function openFormerHouseholdFixture({seed=true,currentLedger=false}={}){
 const db=await openCommunityFixture({seed:false,currentLedger});
 try{
  await db.transaction(tx=>tx.exec(target+buildFormerHouseholdExportSchema().body));
  if(seed){await seedBilling(db);await seedCommunity(db);await seedFormerHousehold(db);}
  return db;
 }catch(e){await db.close();throw e;}
}
export async function seedFormerHousehold(db){
 const family={};
 for(const label of ['A','B','C'])family[label]=(await db.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds[label]])).rows[0].family_profile_id;
 const rows=[
  [101,'B','B','A'],[102,'B','A','A'],[103,'B','B','C'],[104,'B','C','B'],[105,'B','C','C'],
  [106,'A','B','A'],[107,'A','A','B'],[108,'A','B','B'],[109,'B',null,'A'],[110,'B','A',null],[111,'B',null,null],
 ];
 for(const [n,f,creator,acceptor] of rows)await db.query(
  'insert into public.family_invitations(id,family_profile_id,created_by_profile_id,invite_code,accepted_by_profile_id,created_at,accepted_at,expires_at,revoked_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
  [uuid(n),family[f],creator?INPUT.actorIds[creator]:null,n.toString(16).padStart(32,'f'),acceptor?INPUT.actorIds[acceptor]:null,ISSUED,acceptor?ACCEPTED:null,'2026-12-11T00:00:00Z','2026-12-12T00:00:00Z']);
 await db.query('insert into public.family_profiles(id,profile_id,family_name) values($1,null,$2)',[uuid(900),'SYNTHETIC_UNATTRIBUTED_PARENT']);
 await db.query('insert into public.family_invitations(id,family_profile_id,created_by_profile_id,accepted_by_profile_id,invite_code,created_at,accepted_at) values($1,$2,$3,$3,$4,$5,$6)',[uuid(113),uuid(900),INPUT.actorIds.A,'f'.repeat(32),ISSUED,ACCEPTED]);
}
