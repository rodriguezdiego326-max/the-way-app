import {profileSessionFixture} from './profile-session-fixture.mjs';
import {localPurpose,memoryControls} from './memory-controls-fixture.mjs';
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
 const apply=(action,prefix=localPurpose)=>db.transaction(tx=>tx.exec("set local solapath.staging_project='';"+prefix+memoryControls(action)));
 await assert.rejects(apply('install',''),/disposable_only/);
 await assert.rejects(apply('install'),/memory_access_drift/);
 await db.exec('revoke update(active),delete on public.memories from authenticated');
 await assert.rejects(apply('install',localPurpose+'alter table public.memories disable row level security;'),/memory_access_drift/);
 await assert.rejects(apply('install',localPurpose+'create policy broad on public.memories using(true);'),/memory_policy_drift/);
 await apply('install');
 await assert.rejects(apply('install'),/memory_access_drift/);
 await assert.rejects(apply('remove',localPurpose+'alter policy local_active_only on public.memories using(true);'),/memory_policy_drift/);
 assert.deepEqual(await checks(),Array(3).fill('test_signed_in'));
 for(const command of [toggle,remove])assert.equal((await run('B',command,'A')).rows.length,0);
 assert.equal((await run('B',toggle,'B')).rows.length,1);
 await assert.rejects(run('B',"update public.memories set content='test'",'B'),/permission denied/);
 await db.query('delete from auth.sessions where id=$1',[sessionId('B')]);
 for(const command of [toggle,remove])await assert.rejects(run('B',command,'B'),/active_session_required/);
 await startSyntheticSession(db,'B');
 assert.equal((await run('B',remove,'B')).rows.length,1);
 assert.equal((await db.query('select count(*)::int n from public.memories where user_id=$1',[INPUT.actorIds.A])).rows[0].n,1005);
 await apply('remove');
 assert.deepEqual(await checks(),['missing_role_grant','test_signed_in','missing_field_or_grant']);
 await assert.rejects(run('A',remove,'A'),/permission denied/);
 await db.exec('grant delete on public.memories to anon');
 assert.equal((await checks())[0],'review_anonymous_grants');
});

import {openSql,writePermissions} from './history-local-schema.mjs';
test('chat transaction requires the reviewed invoker, active owner and both inserts',async t=>{
 const db=await openFormerHouseholdFixture({currentLedger:true});
 t.after(()=>db.close());
 const report=readFileSync(new URL('ask-history-readiness.sql',import.meta.url),'utf8');
 const check=async()=> (await db.exec(report))[2].rows[0].result;
 assert.equal(await check(),'missing');
 await db.exec(writePermissions+openSql);
 assert.equal(await check(),'test_signed_in');
 const rpc='public.start_ask_chat_v1(uuid,uuid,text,text,text)';
 await db.exec('grant execute on function '+rpc+' to anon');
 assert.equal(await check(),'review_permissions');
 await db.exec('revoke execute on function '+rpc+' from anon;alter function '+rpc+' security definer');
 assert.equal(await check(),'review_permissions');
 await db.exec('alter function '+rpc+' security invoker');
 const sub=INPUT.actorIds.A;
 await startSyntheticSession(db,'A');
 const start=(id,owner=sub,text='Pregunta')=>db.transaction(async tx=>{
  const claims={sub,role:'authenticated',session_id:sessionId('A'),exp:Math.floor(Date.now()/1000)+900};
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[sub,JSON.stringify(claims)]);
  return (await tx.query("select public.start_ask_chat_v1($1,$2,$3,'life','es') as result",[owner,id,text])).rows[0].result;
 });
 const id=crypto.randomUUID();
 const counts=async()=> (await db.query('select (select count(*)::int from public.ask_conversations where id=$1) as chats,(select count(*)::int from public.ask_messages where conversation_id=$1) as messages',[id])).rows[0];
 await assert.rejects(start(id,INPUT.actorIds.B),/chat_start_unavailable/);
 await assert.rejects(start(id,sub,'   '),/chat_start_unavailable/);
 await db.exec("create policy reject_test on public.ask_messages as restrictive for insert to authenticated with check(false)");
 await assert.rejects(start(id),/row-level security/);
 assert.deepEqual(await counts(),{chats:0,messages:0});
 await db.exec("drop policy reject_test on public.ask_messages");
 const saved=await start(id);
 assert.equal(saved.chat,id);
 assert.equal(saved.account,sub);
 assert.ok(saved.message);
 await assert.rejects(start(id),/duplicate key/);
 assert.deepEqual(await counts(),{chats:1,messages:1});
 await db.query('delete from auth.sessions where id=$1',[sessionId('A')]);
 await assert.rejects(start(crypto.randomUUID()),/active_session_required/);
 const audit=readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8');
 const removal=async()=> (await db.exec(audit))[2].rows.find(r=>r.relation==='ask_conversations'&&r.operation==='DELETE').next_check;
 assert.equal(await removal(),'test_signed_in');
 // The remaining single-column cascade alone cannot guarantee matching owners.
 await db.exec('alter table public.ask_messages drop constraint a17_ask_messages_parent_owner');
 assert.equal(await removal(),'review_cascade');
});

test('profile consent and Memory updates require a current login and the same account',async t=>{
 const db=await openFormerHouseholdFixture({currentLedger:true});
 t.after(()=>db.close());
 const audit=readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8');
 const checks=async()=> (await db.exec(audit))[2].rows.filter(r=>r.relation==='profiles').map(r=>r.next_check);
 const expect=async result=>assert.deepEqual(await checks(),[result,result]);
 // Model a separate rehearsal only. No hosted project or connection.
 await db.exec(`grant update(memory_enabled,ai_processing_consent,ai_processing_consent_at,ai_processing_consent_version)
  on public.profiles to authenticated;`);
 await expect('review_profile_session');
 await db.exec(profileSessionFixture);
 await expect('test_signed_in');
 const sub=INPUT.actorIds.A;
 for(const who of ['A','B'])await startSyntheticSession(db,who);
 const update=(sid,target,account=sub)=>db.transaction(async tx=>{
  const claims={sub:account,session_id:sid,role:'authenticated',exp:Math.floor(Date.now()/1000)+900};
  await tx.exec('set local role authenticated');
  await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[account,JSON.stringify(claims)]);
  return (await tx.query('update public.profiles set memory_enabled=false,ai_processing_consent=false where id=$1 returning id',[target])).rows.length;
 });
 assert.equal(await update(sessionId('A'),sub),1);
 assert.equal(await update(sessionId('A'),INPUT.actorIds.B),0);
 await assert.rejects(update(sessionId('B'),sub),/active_session_required/);
 await db.query('delete from auth.sessions where id=$1',[sessionId('A')]);
 await assert.rejects(update(sessionId('A'),sub),/active_session_required/);
 assert.equal(await update(sessionId('B'),INPUT.actorIds.B,INPUT.actorIds.B),1);
 await db.exec('alter policy local_profile_active on public.profiles with check(true)');
 await expect('review_profile_session');
 await db.exec('drop policy local_profile_active on public.profiles');
 await expect('review_profile_session');
});
