import {checkStagingAsk} from "./release-host/staging-ask-qualification.mjs";
import {checkStagingLedger} from "./release-host/staging-ledger-qualification.mjs";
import {checkAskSessions} from "./release-host/ask-session-checks.mjs";
import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {buildBootstrap,sqlStatements} from '../../scripts/assemble-subscription-staging-bootstrap.mjs';
// Auth identities and claims remain synthetic. Load the reviewed V2 authorization
// statements instead of imitating both owner and MFA failures with one error.
const foundation = buildBootstrap().sql;
const ownerSql = [
  'app_admins_table','app_admins_revoke','get_app_admin_role_function',
  'get_app_admin_role_revoke','get_app_admin_role_grant','require_app_owner_current_aal2',
  'require_app_owner_revoke','app_admins_rls',
].map(label => {
  const parts = foundation.split(' :: ' + label + '\n');
  assert.equal(parts.length,2,label);
  return sqlStatements(parts[1])[0].text;
}).join('\n');
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create schema private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
grant usage on schema auth,private to authenticated;
create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
create table public.profiles(id uuid primary key references auth.users);
create table public.family_account_memberships(id uuid primary key,family_profile_id uuid not null,profile_id uuid not null unique references public.profiles,role text not null check(role in ('OWNER','ADULT')),unique(family_profile_id,profile_id));
create function private.is_family_account_member(p_family uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.family_account_memberships m where m.family_profile_id=p_family and m.profile_id=auth.uid()) $$;
${ownerSql}
create table public.family_members(id uuid primary key,family_profile_id uuid not null);
create table public.family_walks(id uuid primary key,family_profile_id uuid not null);
alter table public.family_members enable row level security;
alter table public.family_walks enable row level security;
grant select,insert,update,delete on public.family_members,public.family_walks to authenticated;
create policy fixture_members on public.family_members for all to authenticated using(private.is_family_account_member(family_profile_id)) with check(private.is_family_account_member(family_profile_id));
create policy fixture_walks on public.family_walks for all to authenticated using(private.is_family_account_member(family_profile_id)) with check(private.is_family_account_member(family_profile_id));
`);
for(const p of ['entitlement-storage.sql','notification-inbox.sql','reconciliation-commit.sql','entitlement-refresh-planning.sql','entitlement-refresh-queue.sql','billing-grace-ledger.sql','purchase-ownership-binding.sql','authenticated-subscription-api.sql','release-host/session.sql','release-host/family-memberships.sql','release-host/notification-worker-controls.sql','release-host/production-worker-rpc.sql','release-host/usage-family-api.sql','release-host/feature-adult-review.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
after(()=>db.close());
const id=n=>'bb60bd46-25f0-4baa-abe0-'+String(n).padStart(12,'0');
const owner=id(1),recipient=id(2),family=id(3),session=id(4),m1=id(5),m2=id(6),now=Date.now(),iso=t=>new Date(t).toISOString();
async function rpc(sql,args=[],role='service_role'){
 await db.exec('set role '+role);try{return (await db.query(sql,args)).rows}finally{await db.exec('reset role')}
}
const check=async(a,s)=>(await rpc('select public.billing_check_active_session($1,$2) ok',[a,s]))[0].ok;
const shared=async()=>(await rpc('select billing_candidate.resolve_shared_family($1) f',[recipient]))[0].f;
const invite=async()=>(await rpc('select billing_candidate.invite_family_seat($1,$2,$3) id',[owner,family,recipient]))[0].id;
test('combined schema installs with paid activation and grace disabled',async()=>{
 assert.equal((await rpc('select public.billing_release_enabled() enabled'))[0].enabled,false);
 assert.equal((await db.query('select enabled from billing_candidate.grace_config')).rows[0].enabled,false);
 assert.equal(await invite(),null);
});
test('active session requires matching account and nonexpired, nondeleted, nonbanned user',async()=>{
 await db.query('insert into auth.users(id) values($1),($2)',[owner,recipient]);
 await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,owner]);
 assert.equal(await check(owner,session),true);assert.equal(await check(recipient,session),false);
 await db.exec("update auth.sessions set not_after=clock_timestamp()-interval '1 minute'");assert.equal(await check(owner,session),false);
 await db.exec("update auth.sessions set not_after=null;update auth.users set banned_until=clock_timestamp()+interval '1 day'");assert.equal(await check(owner,session),false);
 await db.exec("update auth.users set banned_until=null,deleted_at=clock_timestamp()");assert.equal(await check(owner,session),false);
 await db.exec("update auth.users set deleted_at=null;delete from auth.sessions");assert.equal(await check(owner,session),false);
});
test('real family membership alone does not prove adult eligibility; accepted seat requires current attestation',async()=>{
 await db.query('insert into public.profiles values($1),($2)',[owner,recipient]);
 await db.query("insert into public.family_account_memberships values($1,$2,$3,'OWNER'),($4,$2,$5,'ADULT')",[m1,family,owner,m2,recipient]);
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
 assert.equal((await rpc('select public.billing_bind_purchase($1,$2,$3,$4,$5,$6,$7) r',['1001',owner,'2001',iso(now),iso(now-1000),'com.rfgforge.solapath.family.monthly',iso(now+86400000)]))[0].r,'stored');
 assert.equal(await invite(),null);
 await db.query("insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at) values($1,$2,clock_timestamp()+interval '1 day'),($3,$4,clock_timestamp()+interval '1 day')",[m1,owner,m2,recipient]);
 const invitation=await invite();assert.ok(invitation);
 assert.equal(await shared(),null);
 assert.equal((await rpc('select billing_candidate.accept_family_seat($1,$2) ok',[owner,invitation]))[0].ok,false);
 assert.equal((await rpc('select billing_candidate.accept_family_seat($1,$2) ok',[recipient,invitation]))[0].ok,true);
 assert.equal(await shared(),family);
 await db.query('update auth.users set deleted_at=clock_timestamp() where id=$1',[recipient]);
 assert.equal(await shared(),null);
 await db.query('update auth.users set deleted_at=null where id=$1',[recipient]);
 await db.query("update auth.users set banned_until=clock_timestamp()+interval '1 day' where id=$1",[owner]);
 assert.equal(await shared(),null);
 await db.query('update auth.users set banned_until=null where id=$1',[owner]);
 assert.equal(await shared(),family);
 await db.exec('update billing_candidate.purchase_binding_config set enabled=false');assert.equal(await shared(),null);
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');assert.equal(await shared(),family);
});
test('family management bridges list only actor seats and prohibit unrelated revocation',async()=>{
 const list=async a=>await rpc('select * from public.billing_list_family_seats($1)',[a]);
 assert.equal((await list(owner)).length,1);
 assert.equal((await list(recipient)).length,1);
 assert.equal((await list(id(999))).length,0);
 const seat=(await list(owner))[0].invitation_id;
 assert.equal((await rpc('select public.billing_revoke_family_seat($1,$2) ok',[id(999),seat]))[0].ok,false);
 assert.equal((await rpc('select public.billing_revoke_family_seat($1,$2) ok',[recipient,seat]))[0].ok,true);
 assert.equal((await list(owner)).length,0);
});

test('Family and shared adult caps are per account and survive a plan change until the UTC reset',async()=>{
 await db.exec('begin');
 try{
  await db.exec("update billing_candidate.purchase_binding_config set enabled=true; update billing_candidate.usage_limits set daily_ask=case plan when 'free' then 1 when 'personal_plus' then 2 when 'family' then 3 else daily_ask end");
  const caps=(await rpc('select public.billing_checkout_ask_limits() caps'))[0].caps;
  assert.deepEqual(caps,{free:1,personal_plus:2,family:3});
  const ask=async account=>(await rpc('select public.billing_reserve_ask($1,false,false,false) r',[account]))[0].r;
  assert.equal(await ask(recipient),'allowed');
  assert.equal(await ask(recipient),'limit_reached');
  const seat=await invite();assert.ok(seat);
  assert.equal((await rpc('select public.billing_accept_family_seat($1,$2) ok',[recipient,seat]))[0].ok,true);
  assert.equal(await ask(recipient),'allowed');
  assert.equal(await ask(recipient),'limit_reached');
  for(let i=0;i<caps.family;i++)assert.equal(await ask(owner),'allowed');
  assert.equal(await ask(owner),'limit_reached');
  assert.equal((await rpc('select public.billing_revoke_family_seat($1,$2) ok',[owner,seat]))[0].ok,true);
  assert.equal(await ask(recipient),'limit_reached');
  await db.query("update billing_candidate.daily_usage set day_utc=(clock_timestamp() at time zone 'UTC')::date-1 where account_id=$1",[recipient]);
  assert.equal(await ask(recipient),'allowed');
  assert.equal(await ask(recipient),'limit_reached');
 }finally{await db.exec('rollback')}
});
test('a replacement invitation ends on departure and remains hidden on rejoin',async()=>{
 const fresh=await invite();assert.ok(fresh);
 assert.equal((await rpc('select public.billing_accept_family_seat($1,$2) ok',[recipient,fresh]))[0].ok,true);
 assert.equal(await shared(),family);
 await db.query('delete from public.family_account_memberships where id=$1',[m2]);assert.equal(await shared(),null);
 await db.query("insert into public.family_account_memberships values($1,$2,$3,'ADULT')",[id(7),family,recipient]);
 assert.equal(await shared(),null);
 for(const actor of [owner,recipient])assert.deepEqual(await rpc('select * from public.billing_list_family_seats($1)',[actor]),[]);
 for(const role of ['anon','authenticated','service_role']){
  assert.equal((await db.query("select has_function_privilege($1::name,'billing_candidate.retire_membership_seats()','EXECUTE') ok",[role])).rows[0].ok,false);
 }
});
test('private attestation and session bridge cannot be used directly by ordinary users',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc('select public.billing_check_active_session($1,$2)',[owner,session],role),/permission denied/);
  await assert.rejects(rpc('select * from billing_candidate.family_membership_authoritative',[],role),/permission denied/);
 }
 for(const role of ['anon','authenticated','service_role'])await assert.rejects(rpc('delete from billing_candidate.family_adult_eligibility',[],role),/permission denied/);
});

test('production worker controls respect release gate and quarantine unknown ownership',async()=>{
 await db.exec('update billing_candidate.purchase_binding_config set enabled=false');
 assert.equal((await rpc('select public.billing_enqueue_refresh() n'))[0].n,0);
 assert.equal((await rpc('select * from public.billing_claim_refresh()')).length,0);
 assert.equal((await rpc('select * from public.billing_claim_notification()')).length,0);
 const args=[id(88),'a'.repeat(64),iso(now-1000),'DID_RENEW','reconcile','9999','8888'];
 const sql='select public.billing_record_notification($1,$2,$3,$4,$5,$6,$7) r';
 assert.equal((await rpc(sql,args))[0].r,'unknown');
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
 assert.equal((await rpc(sql,args))[0].r,'stored');
 assert.equal((await rpc(sql,args))[0].r,'already_stored');
 const j=(await rpc('select * from public.billing_claim_notification()'))[0];
 assert.equal(j.notification_id,id(88));
 assert.equal((await rpc('select public.billing_lookup_bound_owner($1) owner',['9999']))[0].owner,null);
 assert.equal((await rpc('select public.billing_fail_notification($1,$2,$3) ok',[j.notification_id,j.lease_token,'unbound']))[0].ok,true);
 assert.equal((await rpc('select * from public.billing_claim_notification()')).length,0);
 assert.equal((await db.query('select reason from billing_candidate.notification_review')).rows[0].reason,'unbound');
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc('select * from public.billing_claim_notification()',[],role),/permission denied/);
  await assert.rejects(rpc('select public.billing_enqueue_refresh()',[],role),/permission denied/);
 }
});

test('checkout reads exactly the active public caps used for reservation',async()=>{
 const sql='select public.billing_checkout_ask_limits() caps';
 const limits=async()=>(await rpc(sql))[0].caps;
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc(sql,[],role),/permission denied/);
  await assert.rejects(rpc('select billing_candidate.checkout_ask_limits()',[],role),/permission denied/);
 }
 await db.exec('begin');
 try{
  await db.exec('update billing_candidate.purchase_binding_config set enabled=false');
  assert.equal(await limits(),null);
  await db.exec("update billing_candidate.purchase_binding_config set enabled=true; update billing_candidate.usage_limits set daily_ask=2 where plan='free'");
  assert.deepEqual(await limits(),{free:2,personal_plus:50,family:50});
  const ask=async()=>(await rpc('select public.billing_reserve_ask($1,false,false,false) r',[recipient]))[0].r;
  assert.deepEqual([await ask(),await ask(),await ask()],['allowed','allowed','limit_reached']);
  await db.exec("delete from billing_candidate.usage_limits where plan='family'");
  assert.equal(await limits(),null);
 }finally{await db.exec('rollback')}
});
test('Ask quota reserves atomically, free advanced requests denied, no caller-controlled limit',async()=>{
 await db.exec('update billing_candidate.purchase_binding_config set enabled=false');
 const sql='select public.billing_reserve_ask($1,$2,$3,$4) r';
 const reserve=async(a,ownerFlag=false,comp=false,advanced=false)=>(await rpc(sql,[a,ownerFlag,comp,advanced]))[0].r;
 assert.equal(await reserve(recipient),'disabled');
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
 assert.equal(await reserve(recipient,false,false,true),'upgrade_required');
 for(let i=0;i<5;i++)assert.equal(await reserve(recipient),'allowed');
 assert.equal(await reserve(recipient),'limit_reached');
 assert.equal(await reserve(recipient,false,true,true),'allowed');
 assert.equal(await reserve(owner,false,false,true),'allowed');
 assert.equal(await reserve(id(999)),'unavailable');
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc(sql,[recipient,true,true,false],role),/permission denied/);
  await assert.rejects(rpc('select * from public.billing_list_family_seats($1)',[owner],role),/permission denied/);
 }
 await assert.rejects(rpc('select * from billing_candidate.daily_usage'),/permission denied/);
});
async function asUser(actor,sid,sql,args=[],aal='aal1',extraClaims={}){
 await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[actor,JSON.stringify({session_id:sid,aal,...extraClaims})]);
 try{return await rpc(sql,args,'authenticated')}finally{await db.exec("reset request.jwt.claim.sub; reset request.jwt.claims")}
}
test('new family content gates preserve legacy and existing data access without bypassing household checks',async()=>{
 const sid=id(90);
 await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[sid,recipient]);
 const create='insert into public.family_members values($1,$2)';
 await asUser(recipient,sid,create,[id(91),family]);
 await assert.rejects(asUser(recipient,sid,create,[id(92),id(93)]),/row-level security/);
 await db.exec('update billing_candidate.feature_enforcement_config set enabled=true');
 await assert.rejects(asUser(recipient,sid,create,[id(94),family]),/row-level security/);
 assert.equal((await asUser(recipient,sid,'select * from public.family_members')).length,1);
 await asUser(recipient,sid,'delete from public.family_members where id=$1',[id(91)]);
 assert.equal((await asUser(recipient,sid,'select * from public.family_members')).length,0);
});
test('adult eligibility request requires own active membership; independent MFA review, no self approval, withdrawal',async()=>{
 const reviewer=id(95),reviewSession=id(96),memberSession=id(90),membership=id(7);
 await db.query('insert into auth.users(id) values($1)',[reviewer]);await db.query('insert into public.profiles values($1)',[reviewer]);
 await db.query("insert into private.app_admins(profile_id,role) values($1,'APP_OWNER')",[reviewer]);
 await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[reviewSession,reviewer]);
 const req='select public.request_family_adult_review($1) ok',review='select public.review_family_adult_eligibility($1,$2,$3) ok';
 assert.equal((await asUser(recipient,memberSession,req,[m1]))[0].ok,false);
 assert.equal((await asUser(recipient,memberSession,req,[membership]))[0].ok,true);
 const pending='select membership_id,account_id from public.list_pending_family_adult_reviews()';
 const denied = async (actor,sid,aal,message) => {
  for(const [query,args] of [[pending,[]],[review,[membership,'approved',true]]]){
   await assert.rejects(asUser(actor,sid,query,args,aal),{code:'42501',message});
  }
 };
 await denied(recipient,memberSession,'aal1','app_owner_required');
 await denied(recipient,memberSession,'aal2','app_owner_required');
 await denied(reviewer,reviewSession,'aal1','mfa_required');
 await db.query('update private.app_admins set active=false where profile_id=$1',[reviewer]);
 await denied(reviewer,reviewSession,'aal2','app_owner_required');
 await db.query("update private.app_admins set active=true,role='APP_ADMIN' where profile_id=$1",[reviewer]);
 await denied(reviewer,reviewSession,'aal2','app_owner_required');
 await db.query("update private.app_admins set role='APP_OWNER' where profile_id=$1",[reviewer]);
 assert.deepEqual(await asUser(reviewer,reviewSession,pending,[],'aal2'),
   [{membership_id:membership,account_id:recipient}]);
 for(const consent of [false,null]){
  assert.equal((await asUser(reviewer,reviewSession,review,[membership,'approved',consent],'aal2'))[0].ok,false);
 }
 const reviewState=async()=> (await db.query(`select
   (select count(*)::int from billing_candidate.adult_review_audit) as audits,
   (select count(*)::int from billing_candidate.family_adult_eligibility where membership_id=$1) as grants,
   (select state from billing_candidate.adult_review_requests where membership_id=$1) as state`,[membership])).rows[0];
 assert.deepEqual(await reviewState(),{audits:0,grants:0,state:'pending'});
 assert.equal((await asUser(reviewer,reviewSession,review,[membership,'approved',true],'aal2'))[0].ok,true);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.adult_review_audit')).rows[0].n,1);
 const seat=await invite();assert.ok(seat);
 assert.equal((await rpc('select public.billing_accept_family_seat($1,$2) ok',[recipient,seat]))[0].ok,true);
 assert.equal(await shared(),family);
 assert.equal((await asUser(recipient,memberSession,'select public.withdraw_family_adult_review($1) ok',[membership]))[0].ok,true);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.family_adult_eligibility where membership_id=$1',[membership])).rows[0].n,0);
 assert.equal((await db.query('select state from billing_candidate.family_seats where invitation_id=$1',[seat])).rows[0].state,'revoked');
 assert.equal(await shared(),null);
 // Reverification must not silently restore a withdrawn invitation.
 await db.query("update billing_candidate.adult_review_requests set requested_at=clock_timestamp()-interval '25 hours' where membership_id=$1",[membership]);
 assert.equal((await asUser(recipient,memberSession,req,[membership]))[0].ok,true);
 await db.query("insert into private.app_admins(profile_id,role) values($1,'APP_OWNER')",[recipient]);
 const beforeSelf=await reviewState();
 assert.deepEqual(await asUser(recipient,memberSession,pending,[],'aal2'),[]);
 assert.equal((await asUser(recipient,memberSession,review,[membership,'approved',true],'aal2'))[0].ok,false);
 assert.deepEqual(await reviewState(),beforeSelf);
 await db.query('delete from private.app_admins where profile_id=$1',[recipient]);
 assert.equal((await asUser(reviewer,reviewSession,review,[membership,'approved',true],'aal2'))[0].ok,true);
 assert.equal(await shared(),null);
 const fresh=await invite();assert.ok(fresh);assert.notEqual(fresh,seat);
 assert.equal((await rpc('select public.billing_accept_family_seat($1,$2) ok',[recipient,seat]))[0].ok,false);
 assert.equal((await rpc('select public.billing_accept_family_seat($1,$2) ok',[recipient,fresh]))[0].ok,true);
 assert.equal(await shared(),family);
 assert.equal((await asUser(reviewer,reviewSession,review,[membership,'revoked',false],'aal2'))[0].ok,true);
 assert.equal(await shared(),null);
 assert.equal((await db.query('select state from billing_candidate.family_seats where invitation_id=$1',[fresh])).rows[0].state,'revoked');
 assert.equal((await db.query('select count(*)::int n from public.family_account_memberships where id=$1',[membership])).rows[0].n,1);
 await db.query('delete from auth.sessions where id=$1',[memberSession]);
 await assert.rejects(asUser(recipient,memberSession,req,[membership]),/active_session_required/);
});

test('AAL2 owner review still requires a current matching session and cannot write protected tables',async()=>{
 const reviewer=id(901),applicant=id(902),household=id(903),membership=id(904),reviewSession=id(905),applicantSession=id(906);
 await db.query('insert into auth.users(id) values($1),($2)',[reviewer,applicant]);
 await db.query('insert into public.profiles values($1),($2)',[reviewer,applicant]);
 await db.query("insert into private.app_admins(profile_id,role) values($1,'APP_OWNER')",[reviewer]);
 await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[reviewSession,reviewer,applicantSession,applicant]);
 await db.query("insert into public.family_account_memberships values($1,$2,$3,'OWNER')",[membership,household,applicant]);
 assert.equal((await asUser(applicant,applicantSession,'select public.request_family_adult_review($1) ok',[membership]))[0].ok,true);
 const pending='select membership_id,account_id from public.list_pending_family_adult_reviews()';
 const review='select public.review_family_adult_eligibility($1,$2,$3) ok';
 const snapshot=async()=>({
  requests:(await db.query('select * from billing_candidate.adult_review_requests order by membership_id')).rows,
  grants:(await db.query('select * from billing_candidate.family_adult_eligibility order by membership_id')).rows,
  audit:(await db.query('select * from billing_candidate.adult_review_audit order by event_id')).rows,
 });
 const before=await snapshot();
 const denied=async sid=>{
  for(const [query,args] of [[pending,[]],[review,[membership,'approved',true]]]){
   await assert.rejects(asUser(reviewer,sid,query,args,'aal2'),{code:'42501',message:'active_session_required'});
  }
  assert.deepEqual(await snapshot(),before);
 };
 for(const sid of [null,'malformed',id(907),applicantSession])await denied(sid);
 await db.query("update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id=$1",[reviewSession]);
 await denied(reviewSession);
 await db.query('update auth.sessions set not_after=null where id=$1',[reviewSession]);
 await db.query("update auth.users set banned_until=clock_timestamp()+interval '1 day' where id=$1",[reviewer]);
 await denied(reviewSession);
 await db.query('update auth.users set banned_until=null,deleted_at=clock_timestamp() where id=$1',[reviewer]);
 await denied(reviewSession);
 await db.query('update auth.users set deleted_at=null where id=$1',[reviewer]);
 const listed=await asUser(reviewer,reviewSession,pending,[],'aal2');
 assert.ok(listed.some(row=>row.membership_id===membership&&row.account_id===applicant));
 for(const query of ['select * from private.app_admins',
  'update private.app_admins set active=true',
  'select * from billing_candidate.family_adult_eligibility',
  'delete from billing_candidate.adult_review_requests',
  'delete from billing_candidate.adult_review_audit']){
  await assert.rejects(asUser(reviewer,reviewSession,query,[],'aal2'),{code:'42501'});
 }
 assert.deepEqual(await snapshot(),before);
 await db.query('delete from auth.sessions where id=$1',[reviewSession]);
 await denied(reviewSession);
});

test('A-14 registry authority and exact AAL2 are not replaced by metadata or authentication-method claims',async()=>{
 const regular=id(920),reviewer=id(921),regularSession=id(922),reviewSession=id(923);
 await db.query('insert into auth.users(id) values($1),($2)',[regular,reviewer]);
 await db.query('insert into public.profiles values($1),($2)',[regular,reviewer]);
 await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[regularSession,regular,reviewSession,reviewer]);
 await db.query("insert into private.app_admins(profile_id,role) values($1,'APP_OWNER')",[reviewer]);
 const snapshot=async()=>({
  requests:(await db.query('select * from billing_candidate.adult_review_requests order by membership_id')).rows,
  grants:(await db.query('select * from billing_candidate.family_adult_eligibility order by membership_id')).rows,
  audit:(await db.query('select * from billing_candidate.adult_review_audit order by event_id')).rows,
 });
 const before=await snapshot();
 const spoof={role:'APP_OWNER',user_metadata:{role:'APP_OWNER',aal:'aal2'},app_metadata:{role:'APP_OWNER'},amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)}]};
 const calls=[['select * from public.list_pending_family_adult_reviews()',[]],
  ['select public.review_family_adult_eligibility($1,$2,$3)',[id(904),'approved',true]]];
 for(const aal of ['aal1','aal2']){
  assert.equal((await asUser(regular,regularSession,'select public.get_app_admin_role() role',[],aal,spoof))[0].role,null);
  for(const [query,args] of calls){
   await assert.rejects(asUser(regular,regularSession,query,args,aal,spoof),{code:'42501',message:'app_owner_required'});
   assert.deepEqual(await snapshot(),before);
  }
 }
 for(const aal of [undefined,null,'','aal1','aal0','aal3','AAL2',['aal2'],{aal:'aal2'}]){
  for(const [query,args] of calls){
   await assert.rejects(asUser(reviewer,reviewSession,query,args,'aal1',{...spoof,aal}),{code:'42501',message:'mfa_required'});
   assert.deepEqual(await snapshot(),before);
  }
 }
 assert.equal((await asUser(reviewer,reviewSession,'select public.get_app_admin_role() role',[],'aal2'))[0].role,'APP_OWNER');
 assert.ok((await asUser(reviewer,reviewSession,calls[0][0],[],'aal2')).some(row=>row.membership_id===id(904)));
 assert.deepEqual(await snapshot(),before);
});

test('A-14 review RPCs deny anonymous and service-role shortcuts without changing review state',async()=>{
 const snapshot=async()=>({
  requests:(await db.query('select * from billing_candidate.adult_review_requests order by membership_id')).rows,
  grants:(await db.query('select * from billing_candidate.family_adult_eligibility order by membership_id')).rows,
  audit:(await db.query('select * from billing_candidate.adult_review_audit order by event_id')).rows,
 });
 const before=await snapshot();
 for(const role of ['anon','service_role']){
  for(const [query,args] of [
   ['select public.request_family_adult_review($1)',[id(904)]],
   ['select public.review_family_adult_eligibility($1,$2,$3)',[id(904),'approved',true]],
   ['select public.withdraw_family_adult_review($1)',[id(904)]],
   ['select public.get_my_family_adult_review()',[]],
   ['select * from public.list_pending_family_adult_reviews()',[]],
  ]){
   await assert.rejects(rpc(query,args,role),{code:'42501'});
   assert.deepEqual(await snapshot(),before);
  }
 }
 for(const role of ['anon','authenticated','service_role']){
  for(const name of ['private.require_app_owner','private.billing_require_active_actor']){
   await assert.rejects(rpc('select '+name+'()',[],role),{code:'42501'});
  }
 }
 assert.deepEqual(await snapshot(),before);
});

test('emergency disable is non-destructive and idempotent',async()=>{
 const before=(await db.query('select count(*)::int n from billing_candidate.observations')).rows[0].n;
 const script=readFileSync(new URL('./release-host/emergency-disable.sql',import.meta.url),'utf8');
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true;update billing_candidate.feature_enforcement_config set enabled=true;update billing_candidate.grace_config set enabled=true');
 await db.exec(script);await db.exec(script);
 assert.equal((await rpc('select public.billing_release_enabled() enabled'))[0].enabled,false);
 assert.equal((await db.query('select enabled from billing_candidate.feature_enforcement_config')).rows[0].enabled,false);
 assert.equal((await db.query('select enabled from billing_candidate.grace_config')).rows[0].enabled,false);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.observations')).rows[0].n,before);
});

test('profile deletion erases associated seat records but does not reassign purchase history',async()=>{
 const person=id(801),seat=id(802);
 await db.query('insert into auth.users(id) values($1)',[person]);
 await db.query('insert into public.profiles(id) values($1)',[person]);
 await db.query("insert into billing_candidate.family_seats(invitation_id,family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state) values($1,$2,$3,$4,$5,$6,'pending')",[seat,family,owner,person,m1,id(803)]);
 const before=(await db.query('select count(*)::int n from billing_candidate.observations')).rows[0].n;
 await db.query('delete from public.profiles where id=$1',[person]);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.family_seats where invitation_id=$1',[seat])).rows[0].n,0);
 await db.query('delete from auth.users where id=$1',[person]);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.observations')).rows[0].n,before);
 assert.equal(await check(person,session),false);
});

checkAskSessions({test,db,id,rpc});

const ledgerPreflight=readFileSync(new URL('./release-host/ledger-readiness.sql',import.meta.url),'utf8');
test('read-only release check matches the installed ledger, signatures and permissions',async()=>{
 const commands=sqlStatements(ledgerPreflight);
 assert.equal(commands.length,4);
 assert.match(commands[0].text,/^begin read only;/i);
 assert.match(commands[1].text,/^set local search_path=pg_catalog;/i);
 assert.match(commands[3].text,/^rollback;/i);
 const results=await db.exec(ledgerPreflight);
 const rows=results[2].rows;
 assert.equal(rows.length,16);
 assert.equal(new Set(rows.map(r=>r.routine)).size,16);
 assert.deepEqual(rows.filter(r=>r.result!=='matched'),[]);
});
test('ledger preflight flags missing helpers, changed logic, changed permissions and extra signatures',async()=>{
 await db.exec('begin');
 try{
  await db.exec(`
   alter function billing_candidate.snapshot_state(billing_candidate.observations) rename to fixture_snapshot;
   create or replace function billing_candidate.release_enabled()
     returns boolean language sql stable security definer set search_path='' as $$ select false $$;
   revoke execute on function billing_candidate.check_active_session(uuid,uuid) from service_role;
   create function billing_candidate.resolve_purchaser() returns text language sql as $$ select 'free'::text $$;
   set local search_path=pg_catalog;
  `);
  const rows=(await db.query(sqlStatements(ledgerPreflight)[2].text)).rows;
  assert.deepEqual(rows.filter(r=>r.result!=='matched'),[
   {routine:'check_active_session',result:'review_permissions'},
   {routine:'release_enabled',result:'review_body'},
   {routine:'resolve_purchaser',result:'unexpected_signature'},
   {routine:'snapshot_state',result:'missing'}
  ]);
 }finally{await db.exec('rollback')}
});

checkStagingLedger({test,db,ledgerPreflight,id});

checkStagingAsk({test,db,id,rpc});
