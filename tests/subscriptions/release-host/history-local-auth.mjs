// This module is called only from the disposable local CLI export job. It
// never accepts a database URL. No release migration or hosted grants.
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {openSql,writePermissions} from './history-local-schema.mjs';
export async function exerciseHistory({sql,actorIds,sessions,exporter,fixture,loss}){
 const {A,B}=actorIds;
 const first=exporter(sessions.A),second=exporter(sessions.B);
 const existing=fixture.perActor.A.ask_conversations[0].id;
 const counts=()=>sql('select (select count(*) from public.ask_conversations),(select count(*) from public.ask_messages)');
 const baseline=counts();
 const report=readFileSync(new URL('privacy-write-readiness.sql',import.meta.url),'utf8');
 const rpcReport=readFileSync(new URL('ask-history-readiness.sql',import.meta.url),'utf8');
 assert.equal(sql(rpcReport),'missing');
 const ready=()=>sql(report).split('\n').filter(s=>s.startsWith('ask_')&&s.endsWith('|test_signed_in')).length;
 assert.equal(ready(),2);
 await assert.rejects(first.startAskChat(A,'Test','passage','en'),/conversation_unconfirmed/);
 await assert.rejects(first.changeConversation(A,existing,'delete'),/change_unconfirmed/);
 assert.equal(counts(),baseline);
 sql(`begin;
  do $$ begin
   if current_database()<>'postgres' or (select count(*) from auth.users)<>3
    or (select count(*) from pg_policy where polrelid in ('public.ask_conversations'::regclass,'public.ask_messages'::regclass))<>2
    then raise exception 'unexpected disposable fixture'; end if;
  end $$;
  ${writePermissions}
  ${openSql}
  notify pgrst,'reload schema';
  commit;`);
 assert.equal(ready(),6);
 assert.equal(sql(rpcReport),'test_signed_in');
 await delay(2000);
 // Only the parent can be written. Failure of the message must roll back both.
 sql('revoke insert(user_id,conversation_id,role,body,structured_payload,response_language) on public.ask_messages from authenticated');
 await assert.rejects(first.startAskChat(A,'Interrupted','passage','en'),/conversation_unconfirmed/);
 assert.equal(counts(),baseline);
 sql('grant insert(user_id,conversation_id,role,body,structured_payload,response_language) on public.ask_messages to authenticated');
 const args={p_account:A,p_chat:crypto.randomUUID(),p_question:'Synthetic',p_language:'en',p_intent:'passage'};
 assert.ok((await sessions.B.rpc('start_ask_chat_v1',args)).error);
 assert.equal(counts(),baseline);
 loss.drop=true;
 const restored=await first.startAskChat(A,'Lost acknowledgement','life','en');
 assert.equal(loss.drop,false);
 assert.equal(loss.calls,1);
 assert.equal((await first.readConversation(A,restored)).length,1);
 assert.ok((await sessions.A.rpc('start_ask_chat_v1',{...args,p_chat:restored})).error);
 assert.equal((await first.readConversation(A,restored)).length,1);
 await first.changeConversation(A,restored,'delete');
 assert.equal(counts(),baseline);
 console.log('PASS atomic first message, denied child rollback, wrong account, lost reply recovery and no duplicate insert');
 const id=await first.startAskChat(A,'Pregunta de prueba','passage','es');
 const question={role:'user',body:'Pregunta de prueba'};
 const answer={role:'assistant',body:'Respuesta',response_language:'es',structured_payload:{answer_summary:'Respuesta',recommended_scripture:[],biblical_basis:[],validation_passed:true,validation_warnings:[]}};

 await first.saveTurn(A,id,answer);
 assert.ok((await first.recentConversations(A)).some(c=>c.id===id&&c.language==='es'));
 assert.deepEqual((await first.readConversation(A,id)).map(m=>m.body),[question.body,answer.body]);
 assert.ok(!(await second.recentConversations(B)).some(c=>c.id===id));
 await assert.rejects(second.readConversation(B,id),/history_unavailable/);
 await assert.rejects(second.saveTurn(B,id,question),/message_unconfirmed/);
 await assert.rejects(second.saveTurn(A,id,question),/account_changed/);
 for(const action of ['archive','delete'])await assert.rejects(second.changeConversation(B,id,action),/change_unconfirmed/);
 assert.ok((await sessions.A.from('ask_messages').delete().eq('conversation_id',id)).error);
 assert.equal((await first.readConversation(A,id)).length,2);
 // Simulate rejection at the parent after the user has confirmed deletion.
 sql('revoke delete on public.ask_conversations from authenticated');
 await assert.rejects(first.changeConversation(A,id,'delete'),/change_unconfirmed/);
 assert.equal((await first.readConversation(A,id)).length,2);
 sql('grant delete on public.ask_conversations to authenticated');
 await first.changeConversation(A,id,'delete');
 assert.equal(counts(),baseline);
 await assert.rejects(first.changeConversation(A,id,'delete'),/change_unconfirmed/);
 await assert.rejects(first.readConversation(A,id),/history_unavailable/);
 console.log('PASS Ask conversation save, two-account isolation, failed delete kept both messages and parent-only delete removed both');
 const archive=await second.startAskChat(B,'turn 0','passage','en');
 const batch=Array.from({length:104},(_,i)=>({user_id:B,conversation_id:archive,role:'user',body:'turn '+(i+1)}));
 assert.equal((await sessions.B.from('ask_messages').insert(batch)).error,null);
 const history=await second.readConversation(B,archive);
 assert.equal(history.length,105);
 assert.deepEqual(new Set(history.map(m=>m.body)),new Set(['turn 0',...batch.map(m=>m.body)]));
 await second.changeConversation(B,archive,'archive');
 assert.ok(!(await second.recentConversations(B)).some(c=>c.id===archive));
 await assert.rejects(second.readConversation(B,archive),/history_unavailable/);
 await assert.rejects(second.changeConversation(B,archive,'archive'),/change_unconfirmed/);
 await assert.rejects(second.saveTurn(B,archive,question),/message_unconfirmed/);
 assert.equal(sql("select count(*) from public.ask_messages where conversation_id='"+archive+"'"),'105');
 sql(`begin;
  revoke insert(id,user_id,title,intent,language),update(archived_at),delete on public.ask_conversations from authenticated;
  revoke insert(user_id,conversation_id,role,body,structured_payload,response_language) on public.ask_messages from authenticated;
  drop policy local_chat_create on public.ask_conversations;
  drop policy local_chat_hide on public.ask_conversations;
  drop policy local_chat_remove on public.ask_conversations;
  drop policy local_message_create on public.ask_messages;
  drop function public.start_ask_chat_v1(uuid,uuid,text,text,text);
  notify pgrst,'reload schema';
  commit;`);
 assert.equal(ready(),2);
 assert.equal(sql(rpcReport),'missing');
 await assert.rejects(second.startAskChat(B,'Test','passage','en'),/conversation_unconfirmed/);
 console.log('PASS 105 messages loaded across two pages and archiving preserved them, blocked later access from active History and returned to read-only grants');
}
