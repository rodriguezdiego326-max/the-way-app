// Disposable in-memory database only. These policies never ship with the app.
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openFormerHouseholdFixture,startSyntheticSession,INPUT} from '../staging-export/former-household/sql-fixture.mjs';
import {sessionId} from '../staging-export/hosted/offline-fixture.mjs';

test('memory controls require both permissions and an active owner policy',async t=>{
 const db=await openFormerHouseholdFixture({currentLedger:true});
 t.after(()=>db.close());
 const report=readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8');
 const checks=async()=> (await db.exec(report))[2].rows.filter(r=>r.relation==='memories').map(r=>r.next_check);
 assert.deepEqual(await checks(),['missing_role_grant','test_signed_in','missing_field_or_grant']);
 for(const user of ['A','B'])await startSyntheticSession(db,user);
 const run=(who,query,owner)=>db.transaction(async tx=>{
  const sub=INPUT.actorIds[who], claims={sub,role:'authenticated',session_id:sessionId(who),exp:Math.floor(Date.now()/1000)+900};
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[sub,JSON.stringify(claims)]);
  return tx.query(query+' where user_id=$1 returning id',[INPUT.actorIds[owner]]);
 });
 const toggle='update public.memories set active=not active';
 const remove='delete from public.memories';
 await assert.rejects(run('B',toggle,'B'),/permission denied/);
 await assert.rejects(run('B',remove,'B'),/permission denied/);
 await db.exec('grant update(active),delete on public.memories to authenticated');
 assert.deepEqual(await checks(),['missing_policy','test_signed_in','missing_policy']);
 assert.equal((await run('B',remove,'B')).rows.length,0);
 await db.exec(`create policy local_update on public.memories for update to authenticated
  using (user_id=(select private.staging_export_actor()))
  with check (user_id=(select private.staging_export_actor()));
  create policy local_delete on public.memories for delete to authenticated
  using (user_id=(select private.staging_export_actor()));`);
 assert.deepEqual(await checks(),Array(3).fill('test_signed_in'));
 for(const command of [toggle,remove])assert.equal((await run('B',command,'A')).rows.length,0);
 assert.equal((await run('B',toggle,'B')).rows.length,1);
 await assert.rejects(run('B',"update public.memories set content='test'",'B'),/permission denied/);
 await db.query('delete from auth.sessions where id=$1',[sessionId('B')]);
 for(const command of [toggle,remove])await assert.rejects(run('B',command,'B'),/active_session_required/);
 await startSyntheticSession(db,'B');
 assert.equal((await run('B',remove,'B')).rows.length,1);
 assert.equal((await db.query('select count(*)::int n from public.memories where user_id=$1',[INPUT.actorIds.A])).rows[0].n,1005);
 await db.exec('grant delete on public.memories to anon');
 assert.equal((await checks())[0],'review_anonymous_grants');
});
