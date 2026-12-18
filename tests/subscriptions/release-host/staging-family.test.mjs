// Forward and rollback use a disposable PostgreSQL database, never a linked project.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {installReleaseFixture} from './release-fixture.mjs';
import {assembleFamily} from './staging-family-assembly.mjs';
const db=new PGlite();
after(()=>db.close());
await installReleaseFixture(sql=>db.exec(sql));
const rows=async sql=>(await db.query(sql)).rows;
const check=readFileSync(new URL('family-readiness.sql',import.meta.url),'utf8');
const report=async()=> (await db.exec(check))[2].rows.filter(row=>row.result!=='matched');
const wiring=async expected=>{
 const result=await db.exec(readFileSync(new URL('family-wiring.sql',import.meta.url),'utf8'));
 assert.deepEqual(result[2].rows,[{membership_trigger:expected,insert_policies:true,reviewed_owners:true,active_or_pending:0}]);
};
const prior=[
 {routine:'billing_candidate.accept_family_seat',result:'review_definition'},
 {routine:'billing_candidate.retire_membership_seats',result:'missing'},
 {routine:'private.billing_can_create_family_content',result:'review_definition'},
];
const [owner,member,family,a,b]=Array.from({length:5},()=>crypto.randomUUID());
await db.exec(`
 create table billing_candidate.customer_sandbox_window(singleton boolean);
 create table billing_candidate.customer_sandbox_receipts(dummy text);
 insert into billing_candidate.customer_sandbox_receipts values ('preserve');
 create table billing_candidate.sandbox_family_grace(dummy text);
 create table billing_candidate.staging_family_apple_sandbox_events(dummy text);
 insert into auth.users(id) values ('${owner}'),('${member}');
 insert into public.profiles values ('${owner}'),('${member}');
 insert into public.family_account_memberships values ('${a}','${family}','${owner}','OWNER'),('${b}','${family}','${member}','ADULT');
 insert into billing_candidate.family_seats(family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,revoked_at)
 values ('${family}','${owner}','${member}','${a}','${b}','revoked',clock_timestamp());`);
const next=assembleFamily('forward'),undo=assembleFamily('rollback');
const [,query,original]=next.match(/if \((select encode[^\n]+)\) is distinct from '([a-f0-9]{64})'/);
const [{fingerprint}]=await rows('select ('+query+') as fingerprint');
assert.notEqual(fingerprint,original);
const forward=next.replace(original,fingerprint),rollback=undo.replace(original,fingerprint);
const snapshot=async()=>Promise.all(['billing_candidate.family_seats','public.family_account_memberships','billing_candidate.customer_sandbox_receipts']
 .map(name=>rows('select to_jsonb(t) as data from '+name+' t order by to_jsonb(t)::text')));
const baseline=await snapshot();
test('Family alignment refuses incorrect target and verifies all 22 functions before and after rollback',async()=>{
 assert.deepEqual(await report(),[]);
 await wiring(true);
 await assert.rejects(db.exec(undo),/unexpected staging fingerprint/);
 await db.exec(rollback);
 assert.deepEqual(await report(),prior);
 await wiring(false);
 await assert.rejects(db.exec(next),/unexpected staging fingerprint/);
 await db.exec(forward);
 assert.deepEqual(await report(),[]);
 await wiring(true);
 await db.exec(rollback);
 assert.deepEqual(await report(),prior);
 await wiring(false);
 assert.deepEqual(await snapshot(),baseline);
});
test('open Sandbox window, non-idle seats, active controls and altered grants block alignment',async()=>{
 for(const sql of [
  'insert into billing_candidate.customer_sandbox_window values (true)',
  "update billing_candidate.family_seats set state='pending',revoked_at=null",
  "update billing_candidate.family_seats set state='accepted',accepted_at=clock_timestamp(),revoked_at=null",
  ...['feature_enforcement_config','purchase_binding_config','grace_config'].map(t=>'update billing_candidate.'+t+' set enabled=true'),
  'grant execute on function public.request_family_adult_review(uuid) to anon'
 ]){
  await db.exec('begin;'+sql);
  try{await assert.rejects(db.exec(forward),/not idle|definitions or permissions/)}
  finally{await db.exec('rollback')}
 }
 assert.deepEqual(await report(),prior);
 await wiring(false);
 assert.deepEqual(await snapshot(),baseline);
});
test('postcondition failure is atomic and the restored trigger ends consent on actual departure',async()=>{
 const broken=forward.replace('after delete or update of','after update of');
 assert.notEqual(broken,forward);
 await assert.rejects(db.exec(broken),/unexpected Family trigger/);
 assert.deepEqual(await report(),prior);
 await wiring(false);
 await db.exec(forward);
 await db.exec("update billing_candidate.family_seats set state='accepted',accepted_at=clock_timestamp(),revoked_at=null");
 await assert.rejects(db.exec(rollback),/not idle/);
 await db.exec("update public.family_account_memberships set role=role");
 assert.equal((await rows('select state from billing_candidate.family_seats'))[0].state,'accepted');
 await db.exec(`delete from public.family_account_memberships where id='${b}';
  insert into public.family_account_memberships values ('${b}','${family}','${member}','ADULT')`);
 assert.equal((await rows('select state from billing_candidate.family_seats'))[0].state,'revoked');
 await db.exec('alter table public.family_account_memberships disable trigger billing_retire_membership_seats');
 await assert.rejects(db.exec(rollback),/unexpected Family trigger/);
});
