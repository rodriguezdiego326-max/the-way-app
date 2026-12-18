// Current SQL and archived installation packets deliberately have different
// prerequisites. Do not remove the seat trigger to make a replay pass.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openFixture,read} from './isolated-ledger-fixture.mjs';
import {openHostedFixture,packet,target} from './staging-export/hosted/offline-fixture.mjs';
import {buildDeletionExtension} from '../../scripts/assemble-deletion-extension.mjs';
import {rateDDL} from './release-host/staging-ask-rate.mjs';

async function current(db){
 const result=await db.query(`select tgname from pg_trigger where not tgisinternal
 and tgrelid='public.family_account_memberships'::regclass and tgenabled='O'`);
 assert.deepEqual(result.rows,[{tgname:'billing_retire_membership_seats'}]);
}
test('historical export seed refuses the live membership trigger on the current ledger',async t=>{
 const db=await openHostedFixture({currentLedger:true});
 t.after(()=>db.close());
 await current(db);
 await assert.rejects(db.exec(target.replaceAll('SET LOCAL','SET')+packet.sql),/a17_fixture_side_effect_wiring/);
 await db.exec('rollback');
 await current(db);
 assert.equal((await db.query('select * from public.profiles')).rows.length,0);
});
test('historical deletion rehearsals refuse the current ledger before writing',async t=>{
 const db=await openFixture();
 t.after(()=>db.close());
 await current(db);
 await db.exec(buildDeletionExtension({withTranslation:true}).sql);
 await assert.rejects(db.exec(read('staging-deletion/prepare.sql')),/not empty disabled staging/);
 await assert.rejects(db.exec(read('staging-deletion-rollback.sql')),/staging isolation prerequisite failed/);
 await db.exec('rollback');
 await current(db);
 assert.deepEqual((await db.query('select * from auth.users')).rows,[]);
});
test('current Ask counters and legacy account-linked logs clear at their proper deletion steps',async t=>{
 const db=await openFixture();
 t.after(()=>db.close());
 await current(db);
 await db.exec(buildDeletionExtension({withTranslation:true}).sql);
 // Rename the empty historical definition only in this new in-memory database.
 await db.exec('alter table public.rate_limit_buckets rename to historical_buckets;'+rateDDL);
 const ids=[crypto.randomUUID(),crypto.randomUUID()];
 for(const id of ids){
  await db.query('insert into auth.users(id) values($1)',[id]);
  await db.query("insert into public.profiles(id,display_name) values($1,'Test')",[id]);
  await db.query("insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at) values($1,'intelligence',17.123456,now())",[id]);
  await db.query("insert into billing_candidate.daily_usage values($1,current_date,'ask',2)",[id]);
  await db.query("insert into public.ai_usage_log(user_id,provider,model) values($1,'test','fixture')",[id]);
  await db.query("insert into public.ai_usage_log(session_id,provider,model) values($1,'test','fixture')",[id]);
 }
 await db.exec("insert into public.ai_usage_log(provider,model) values('test','fixture')");
 const state=async id=>(await db.query(`select
  (select count(*)::int from public.rate_limit_buckets where profile_id=$1::uuid) short,
  (select count(*)::int from public.ai_usage_log where user_id=$1::uuid or session_id=$1::uuid::text) linked,
  (select count(*)::int from public.ai_usage_log where user_id is null and session_id is null) unlinked,
  (select coalesce(sum(used),0)::int from billing_candidate.daily_usage where account_id=$1::uuid) daily`,[id])).rows[0];
 const initial={short:1,linked:2,unlinked:1,daily:2};
 for(const id of ids)assert.deepEqual(await state(id),initial);
 for(let i=0;i<2;i++){
  await db.transaction(async tx=>{
   await tx.exec('set local role service_role');
   await tx.query("select public.delete_account_data($1,'test')",[ids[0]]);
  });
  assert.deepEqual(await state(ids[0]),{short:0,linked:0,unlinked:1,daily:2});
  assert.deepEqual(await state(ids[1]),initial);
 }
 await db.query('delete from auth.users where id=$1',[ids[0]]);
 assert.deepEqual(await state(ids[0]),{short:0,linked:0,unlinked:1,daily:0});
 assert.deepEqual(await state(ids[1]),initial);
});
