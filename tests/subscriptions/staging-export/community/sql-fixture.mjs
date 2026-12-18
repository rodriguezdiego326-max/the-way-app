// Disposable in-memory PostgreSQL only. Never included in the installer.
import {openBillingFixture,seedBilling,actorQuery,startSyntheticSession,INPUT} from '../billing/sql-fixture.mjs';
import {buildCommunityExportSchema,project,purpose} from '../../../../scripts/assemble-staging-community-export.mjs';
export {actorQuery,startSyntheticSession,INPUT};
export const target=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';`;
export const stamp='2026-12-12T00:00:00Z';
export const uuid=n=>`70000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const secret='SYNTHETIC_COMMUNITY_EXCLUDED';
export async function openCommunityFixture({seed=true,currentLedger=false}={}){
 const db=await openBillingFixture({seed:false,currentLedger});
 try{
  await db.transaction(tx=>tx.exec(target+buildCommunityExportSchema().body));
  if(seed){await seedBilling(db);await seedCommunity(db);}
  return db;
 }catch(e){await db.close();throw e;}
}
export async function seedCommunity(db){
 const families={};
 for(const [i,label] of ['A','B','C'].entries()){
  const actor=INPUT.actorIds[label];
  families[label]=(await db.query('select family_profile_id from public.family_account_memberships where profile_id=$1',[actor])).rows[0].family_profile_id;
  if(label!=='C')await db.query('insert into private.app_admins(profile_id,role,active,created_at,updated_at) values($1,$2,$3,$4,$4)',[actor,label==='A'?'APP_OWNER':'APP_ADMIN',label==='A',stamp]);
  await db.query("insert into public.church_profiles(id,name,city,website,user_id,source,created_at) values($1,$2,null,null,$3,'user_created',$4)",[uuid(i+1),label+'_OWN_CHURCH',actor,stamp]);
  await db.query("insert into public.circles(id,name,circle_type,description,owner_profile_id,privacy,created_at,updated_at) values($1,$2,'Other',null,$3,'PRIVATE',$4,$4)",[uuid(i+10),label+'_OWN_CIRCLE',actor,stamp]);
  await db.query('insert into public.sermons(id,date,speaker,title,passage,series,user_id,created_at) values($1,$2,null,$3,$4,null,$5,$2)',[uuid(i+20),stamp,label+'_OWN_SERMON','John 3:16',actor]);
 }
 // A issuer -> C acceptor, shared current household; B is in another household.
 const invitations=[
  [31,families.A,INPUT.actorIds.A,INPUT.actorIds.C],
  [32,families.A,INPUT.actorIds.C,INPUT.actorIds.A],
  [33,families.A,INPUT.actorIds.C,INPUT.actorIds.C],
  [34,families.B,INPUT.actorIds.B,null],
  [35,families.B,INPUT.actorIds.A,INPUT.actorIds.B], // crossed subject, wrong current household
 ];
 for(const [n,family,creator,acceptor] of invitations)await db.query('insert into public.family_invitations(id,family_profile_id,created_by_profile_id,invite_code,accepted_by_profile_id,created_at,accepted_at) values($1,$2,$3,$4,$5,$6,$7)',[uuid(n),family,creator,'e'.repeat(20)+String(n).padStart(12,'0'),acceptor,stamp,acceptor?stamp:null]);
 // Unowned released directory content must never be assigned to a requester.
 await db.query("insert into public.church_profiles(id,name,user_id,source) values($1,$2,null,'released')",[uuid(40),secret]);
}
