// Synthetic rows only. Never included in a hosted installation packet.
import {openPushFixture,actorQuery,startSyntheticSession,INPUT} from '../push/sql-fixture.mjs';
import {buildBillingExportSchema,project,purpose} from '../../../../scripts/assemble-staging-billing-export.mjs';
export {actorQuery,startSyntheticSession,INPUT};
export const target=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';`;
export const stamp='2026-12-12T00:00:00Z',later='2026-12-13T00:00:00Z';
export const uuid=i=>`60000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
export async function mirrorProviderDefaults(db){
 // PGlite has no Supabase default ACLs. Represent the six observed non-billing
 // service privilege booleans with SELECT in this disposable fixture only.
 // This is not an assertion of the hosted projects' exact underlying ACLs.
 await db.exec('GRANT SELECT ON public.family_account_memberships,public.family_invitations,public.family_members,public.family_profiles,public.family_walks,public.profiles TO service_role;');
}
export async function openBillingFixture({seed=true,currentLedger=false}={}){
 const db=await openPushFixture({currentLedger});
 try{
  await mirrorProviderDefaults(db);
  await db.transaction(tx=>tx.exec(target+buildBillingExportSchema().body));
  if(seed)await seedBilling(db);
  return db;
 }catch(e){await db.close();throw new Error(e.message);}
}
export async function seedBilling(db){
 const memberships={};
 for(const label of ['A','B','C'])memberships[label]=(await db.query('select id,family_profile_id from public.family_account_memberships where profile_id=$1',[INPUT.actorIds[label]])).rows[0];
 for(const [i,label] of ['A','B','C'].entries()){
  const actor=INPUT.actorIds[label],m=memberships[label].id,original=String(700001+i),transaction=String(800001+i);
  await db.query("insert into billing_candidate.adult_review_requests(membership_id,account_id,requested_at,state,reviewed_at,reviewer_id) values($1,$2,$3,'declined',$3,$4)",[m,actor,stamp,INPUT.actorIds.B]);
  await db.query("insert into billing_candidate.adult_review_audit(event_id,membership_id,account_id,reviewer_id,action,recorded_at) values($1,$2,$3,$4,'declined',$5)",[uuid(i+1),m,actor,INPUT.actorIds.B,stamp]);
  await db.query('insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at) values($1,$2,$3,$4)',[m,actor,stamp,later]);
  await db.query("insert into billing_candidate.daily_usage values($1,'2026-12-12','ask',$2)",[actor,i+1]);
  await db.query('insert into billing_candidate.lineages values($1,$2)',[original,actor]);
  await db.query('insert into billing_candidate.transaction_owners values($1,$2)',[transaction,original]);
  await db.query("insert into billing_candidate.observations values($1,$2,$3,$4,$4,'com.rfgforge.solapath.plus.monthly',1,$5,true,'Production')",[original,actor,transaction,stamp,later]);
  await db.query('insert into billing_candidate.grace_evidence values($1,$2,$2,$3,true)',[original,stamp,later]);
  await db.query("insert into billing_candidate.notification_inbox(environment,notification_id,payload_hash,signed_at,notification_type,kind,original_transaction_id,transaction_id,received_at,state) values('Production',$1,$2,$3,'DID_RENEW','reconcile',$4,$5,$3,'queued')",[uuid(i+10),'a'.repeat(64),stamp,original,transaction]);
  await db.query("insert into billing_candidate.notification_review values($1,'Production','review',$2)",[uuid(i+10),stamp]);
  await db.query("insert into billing_candidate.refresh_jobs(original_transaction_id,state) values($1,'queued')",[original]);
 }
 await db.query("insert into billing_candidate.family_seats(invitation_id,family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,created_at,expires_at) values($1,$2,$3,$4,$5,$6,'pending',$7,$8)",[uuid(20),memberships.A.family_profile_id,INPUT.actorIds.A,INPUT.actorIds.C,memberships.A.id,memberships.C.id,stamp,later]);
 // FK-valid crossed ownership and same identifier in Sandbox must not leak.
 for(const [id,original,transaction,environment] of [[31,'700001','800002','Production'],[32,'700002','800001','Production'],[33,'700001','800001','Sandbox']]){
  await db.query("insert into billing_candidate.notification_inbox(environment,notification_id,payload_hash,signed_at,notification_type,kind,original_transaction_id,transaction_id,received_at,state) values($1,$2,$3,$4,'DID_RENEW','reconcile',$5,$6,$4,'queued')",[environment,uuid(id),'b'.repeat(64),stamp,original,transaction]);
  if(environment==='Production')await db.query("insert into billing_candidate.notification_review values($1,'Production','review',$2)",[uuid(id),stamp]);
 }
}
