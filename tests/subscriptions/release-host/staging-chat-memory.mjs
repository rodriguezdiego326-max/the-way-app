// Generate only. A failed check aborts the transaction. A successful test
// discards all changes before the outer rollback. No client or network calls.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {writePermissions,openSql} from './history-local-schema.mjs';
assert.equal(createHash('sha256').update(writePermissions+openSql).digest('hex'),'a183e6f378c18c4c867651f73a82d4ce5c8e7e43fc24957f72c17ec2153a3e39');
export const rehearsal=`begin isolation level repeatable read;
set local search_path=pg_catalog;
set local lock_timeout='500ms';
set local statement_timeout='8s';
do $check$
declare
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); expired uuid:=gen_random_uuid();
 ca uuid:=gen_random_uuid(); cb uuid:=gen_random_uuid(); ma uuid:=gen_random_uuid(); mb uuid:=gen_random_uuid();
 claim_a text:=jsonb_build_object('sub',a,'role','authenticated','session_id',sa)::text;
 claim_b text:=jsonb_build_object('sub',b,'role','authenticated','session_id',sb)::text;
 resp jsonb;
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) or billing_candidate.release_enabled() is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from pg_proc where pronamespace='public'::regnamespace and proname='start_ask_chat_v1')
 or (select count(*) from pg_class where oid in ('public.ask_messages'::regclass,'public.ask_conversations'::regclass,'public.memories'::regclass)
  and relkind='r' and relrowsecurity and not has_any_column_privilege('authenticated',oid,'INSERT,UPDATE')
  and not has_table_privilege('authenticated',oid,'DELETE'))<>3
 or exists(select from pg_trigger where not tgisinternal and tgrelid in ('auth.users'::regclass,'auth.sessions'::regclass,
  'public.ask_conversations'::regclass,'public.ask_messages'::regclass,'public.memories'::regclass))
 or not exists(select from pg_constraint where conrelid='public.ask_messages'::regclass and convalidated
  and pg_get_constraintdef(oid)='FOREIGN KEY (conversation_id, user_id) REFERENCES public.ask_conversations(id, user_id) ON DELETE CASCADE')
 or (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_proc where oid='private.billing_require_active_actor()'::regprocedure)
  is distinct from '3458722adf1aa954699b3dd37ea2c3ee04421ef6aa033523eae9e9060312e020'
 then raise exception 'unexpected baseline';end if;
 begin
  insert into auth.users(id) values(a),(b);
  insert into auth.sessions(id,user_id,not_after) values(sa,a,null),(sb,b,null),(expired,a,now()-interval '2 minutes');
  insert into public.memories(id,user_id,category,content,active) values(ma,a,'life','QA-A',true),(mb,b,'life','QA-B',true);
  execute $rights$${writePermissions}$rights$;
  execute $opening$${openSql}$opening$;
  grant update(active),delete on public.memories to authenticated;
  create policy rehearsal_memory_update on public.memories for update to authenticated
    using(user_id=(select private.staging_export_actor())) with check(user_id=(select private.staging_export_actor()));
  create policy rehearsal_memory_delete on public.memories for delete to authenticated
    using(user_id=(select private.staging_export_actor()));
  perform set_config('request.jwt.claims',claim_a,true);
  set local role authenticated;
  if current_user<>'authenticated' or auth.uid() is distinct from a or not row_security_active('public.ask_messages')
   or not row_security_active('public.memories') then raise exception 'unexpected actor';end if;
  resp:=public.start_ask_chat_v1(a,ca,'QA question','life','en');
  if resp->>'account' is distinct from a::text or resp->>'chat' is distinct from ca::text
    or (select count(*) from public.ask_messages where conversation_id=ca and role='user')<>1 then raise exception 'first pair';end if;
  begin
   perform public.start_ask_chat_v1(a,ca,'QA retry','life','en');
   raise exception 'duplicate';exception when unique_violation then null;
  end;
  insert into public.ask_messages(conversation_id,user_id,role,body,response_language) values(ca,a,'assistant','QA answer','en');
  perform set_config('request.jwt.claims',claim_b,true);
  perform public.start_ask_chat_v1(b,cb,'QA pregunta','prayer','es');
  if exists(select from public.ask_messages where conversation_id=ca) or exists(select from public.memories where id=ma)
    then raise exception 'other read';end if;
  begin
   insert into public.ask_messages(conversation_id,user_id,role,body) values(ca,b,'user','QA foreign');
   raise exception 'cross-owner append';exception when insufficient_privilege then null;
  end;
  update public.memories set active=false where id=ma;
  if found then raise exception 'other memory';end if;
  delete from public.ask_conversations where id=ca;
  if found then raise exception 'other chat';end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated','session_id',expired)::text,true);
  begin
   update public.memories set active=false where id=ma;
   if found then raise exception 'expired memory';end if;
  exception when insufficient_privilege then null;end;
  begin
   perform public.start_ask_chat_v1(a,gen_random_uuid(),'QA expired','life','en');
   raise exception 'expired chat';exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',claim_a,true);
  update public.ask_conversations set archived_at=now() where id=ca;
  if not found then raise exception 'archive';end if;
  begin
   insert into public.ask_messages(conversation_id,user_id,role,body) values(ca,a,'user','QA late');
   raise exception 'archived append';exception when insufficient_privilege then null;
  end;
  update public.memories set active=false where id=ma and active;
  if not found then raise exception 'disable';end if;
  delete from public.memories where id=ma and not active;
  if not found then raise exception 'erase memory';end if;
  delete from public.ask_conversations where id=ca;
  if not found then raise exception 'erase chat';end if;
  reset role;
  if exists(select from public.ask_messages where user_id=a) or exists(select from public.memories where user_id=a)
    or (select count(*) from public.ask_messages where conversation_id=cb and user_id=b)<>1
    or not exists(select from public.memories where id=mb and active)
    then raise exception 'owner cleanup';end if;
  raise exception using errcode='P7794',message='discard rehearsal';
 exception when sqlstate 'P7794' then if sqlerrm<>'discard rehearsal' then raise;end if;end;
 if exists(select from auth.users where id in (a,b)) or exists(select from public.memories where id in (ma,mb))
 or exists(select from public.ask_conversations where id in (ca,cb))
 or exists(select from pg_proc where pronamespace='public'::regnamespace and proname='start_ask_chat_v1')
 or exists(select from pg_class where oid in ('public.ask_messages'::regclass,'public.ask_conversations'::regclass,'public.memories'::regclass)
    and (has_any_column_privilege('authenticated',oid,'INSERT,UPDATE') or has_table_privilege('authenticated',oid,'DELETE')))
 then raise exception 'rollback';end if;
end;
$check$;
select 'chat_memory_rollback_pass' as result;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(rehearsal);
