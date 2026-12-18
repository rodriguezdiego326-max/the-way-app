import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openFixture,read} from '../isolated-ledger-fixture.mjs';
import {buildDeletionExtension} from '../../../scripts/assemble-deletion-extension.mjs';
import {openHostedFixture,packet,target} from '../staging-export/hosted/offline-fixture.mjs';
import {reviewedFamilyTrigger,exportTrial,deletionTrial} from './current-family-fixtures.mjs';

const valid=async db=>(await db.query('select '+reviewedFamilyTrigger+' ok')).rows[0].ok;
const relation='public.family_account_memberships';
const fn='billing_candidate.retire_membership_seats()';
const hook='billing_retire_membership_seats';

test('current export seed and independent readback preserve the exact Family trigger',async t=>{
 const db=await openHostedFixture({currentLedger:true});
 t.after(()=>db.close());
 const {body,verify}=exportTrial(packet);
 assert.equal(await valid(db),true);
 for(const change of [
  'alter table '+relation+' disable trigger '+hook,
  'drop trigger '+hook+' on '+relation,
  'grant execute on function '+fn+' to authenticated',
  'alter function '+fn+' security invoker',
  'alter function '+fn+" set search_path='public'",
  'create or replace function '+fn+" returns trigger language plpgsql security definer set search_path='' as $$begin return null; end;$$",
  'create trigger extra after delete on public.profiles for each row execute function '+fn,
  'drop trigger '+hook+' on '+relation+'; create trigger '+hook+' after delete or update of profile_id on '+relation+' for each row execute function '+fn
 ]){
  await assert.rejects(db.transaction(tx=>tx.exec(change+';'+target+body)),/a17_fixture_side_effect_wiring/);
  assert.equal(await valid(db),true);
 }
 await assert.rejects(db.transaction(async tx=>{await tx.exec(target+body);throw Error('late error')}),/late error/);
 assert.equal((await db.query('select count(*)::int n from public.memories')).rows[0].n,0);
 await db.transaction(tx=>tx.exec(target+body));
 await db.exec(target.replaceAll('SET LOCAL','SET')+verify);
 assert.equal((await db.query('select count(*)::int n from public.memories')).rows[0].n,1007);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.family_seats')).rows[0].n,0);
 await assert.rejects(db.transaction(tx=>tx.exec(target+body)),/a17_fixture_existing_data/);
 assert.equal(await valid(db),true);
});
test('current deletion accepts only the reviewed membership hook and rolls back household fixtures',async t=>{
 const db=await openFixture();
 t.after(()=>db.close());
 await db.exec(buildDeletionExtension({withTranslation:true}).sql);
 const {prepare,rollback}=deletionTrial();
 await assert.rejects(db.transaction(tx=>tx.exec('alter table '+relation+' disable trigger '+hook+';'+prepare)),/not empty disabled staging/);
 await assert.rejects(db.transaction(tx=>tx.exec("insert into auth.users(id) values(gen_random_uuid());"+prepare)),/not empty disabled staging/);
 await db.exec(prepare);
 await db.exec(read('staging-deletion/retire.sql'));
 const [result]=(await db.exec(rollback)).slice(-1);
 for(const k of ['auth_rows','profiles','audits','translation_settings','households','seats'])assert.equal(result.rows[0][k],0);
 assert.equal(await valid(db),true);
});
