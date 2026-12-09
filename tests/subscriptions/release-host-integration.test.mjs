import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role;
create schema auth;
create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
create table public.profiles(id uuid primary key references auth.users);
create table public.family_account_memberships(id uuid primary key,family_profile_id uuid not null,profile_id uuid not null unique references public.profiles,role text not null check(role in ('OWNER','ADULT')),unique(family_profile_id,profile_id));`);
for(const p of ['entitlement-storage.sql','notification-inbox.sql','reconciliation-commit.sql','entitlement-refresh-planning.sql','entitlement-refresh-queue.sql','billing-grace-ledger.sql','purchase-ownership-binding.sql','authenticated-subscription-api.sql','release-host/session.sql','release-host/family-memberships.sql','release-host/notification-worker-controls.sql','release-host/production-worker-rpc.sql','release-host/usage-family-api.sql'])await db.exec(readFileSync(new URL(p,import.meta.url),'utf8'));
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
 await db.exec('update billing_candidate.purchase_binding_config set enabled=false');assert.equal(await shared(),null);
 await db.exec('update billing_candidate.purchase_binding_config set enabled=true');assert.equal(await shared(),family);
 await db.query('delete from public.family_account_memberships where id=$1',[m2]);assert.equal(await shared(),null);
 await db.query("insert into public.family_account_memberships values($1,$2,$3,'ADULT')",[id(7),family,recipient]);
 assert.equal(await shared(),null);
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
