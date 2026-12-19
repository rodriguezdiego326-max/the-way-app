begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
select
not exists(select from public.ask_messages m left join public.ask_conversations c on c.id=m.conversation_id
where c.id is null or m.user_id is distinct from c.user_id) as ownership_consistent,
exists(select from pg_constraint where conrelid='public.ask_conversations'::regclass and contype='u'
 and pg_get_constraintdef(oid)='UNIQUE (id, user_id)') as owner_key_available,
exists(select from pg_constraint where conrelid='public.ask_messages'::regclass and convalidated
 and pg_get_constraintdef(oid)='FOREIGN KEY (conversation_id, user_id) REFERENCES public.ask_conversations(id, user_id) ON DELETE CASCADE') as owner_link_available;
rollback;
