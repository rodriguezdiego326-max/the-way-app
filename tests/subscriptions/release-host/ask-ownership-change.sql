-- Reviewed separately from installation. No grant or row repair.
-- Submit as one transaction only after verifying the target on the same revision.
do $ownership$
declare prior text:=current_setting('search_path'); prior_timeout text:=current_setting('lock_timeout');
begin
 perform set_config('search_path','pg_catalog',true);
 perform set_config('lock_timeout','2s',true);
 lock table public.ask_conversations,public.ask_messages in share row exclusive mode nowait;
 if (select count(*) from pg_class where oid in ('public.ask_conversations'::regclass,'public.ask_messages'::regclass)
   and relkind='r' and relrowsecurity)<>2
 or (select count(*) from pg_attribute where attrelid in ('public.ask_conversations'::regclass,'public.ask_messages'::regclass)
   and (attname in ('id','user_id') or (attname='conversation_id' and attrelid='public.ask_messages'::regclass))
   and attnum>0 and not attisdropped and attnotnull and atttypid='uuid'::regtype)<>5
 or not exists(select from pg_constraint where conrelid='public.ask_messages'::regclass and contype='f' and convalidated
   and pg_get_constraintdef(oid)='FOREIGN KEY (conversation_id) REFERENCES public.ask_conversations(id) ON DELETE CASCADE')
 then raise exception 'unexpected chat schema'; end if;
 if exists(select from pg_constraint where conrelid in ('public.ask_messages'::regclass,'public.ask_conversations'::regclass)
   and (conname in ('ask_conversation_owner_v1','ask_message_owner_v1')
     or pg_get_constraintdef(oid)='UNIQUE (id, user_id)'
     or (contype='f' and confrelid='public.ask_conversations'::regclass and cardinality(conkey)>1)))
 then raise exception 'review existing chat owner keys'; end if;
 if exists(select from public.ask_messages m left join public.ask_conversations c on c.id=m.conversation_id
    where c.id is null or c.user_id is distinct from m.user_id)
 then raise exception 'chat owner reconciliation required'; end if;
 alter table public.ask_conversations add constraint ask_conversation_owner_v1 unique (id,user_id);
 alter table public.ask_messages add constraint ask_message_owner_v1 foreign key(conversation_id,user_id)
  references public.ask_conversations(id,user_id) on delete cascade;
 if not exists (select from pg_constraint where conrelid='public.ask_messages'::regclass
   and conname='ask_message_owner_v1' and convalidated and pg_get_constraintdef(oid)=
   'FOREIGN KEY (conversation_id, user_id) REFERENCES public.ask_conversations(id, user_id) ON DELETE CASCADE')
 then raise exception 'owner pair unconfirmed'; end if;
 perform set_config('lock_timeout',prior_timeout,true);
 perform set_config('search_path',prior,true);
end;
$ownership$;
