-- Catalog only. Identify operations worth testing in a disposable account.
-- Neither role privileges nor policy presence prove correct ownership checks.
begin read only;
set local search_path=pg_catalog;
with required(relation,operation,fields) as (values
 ('profiles','UPDATE','ai_processing_consent ai_processing_consent_at ai_processing_consent_version'),
 ('profiles','UPDATE','memory_enabled'),
 ('memories','SELECT','id user_id active category content source sensitivity user_confirmed created_at'),
 ('memories','UPDATE','active'),
 ('memories','DELETE',''),
 ('ask_conversations','SELECT','id user_id archived_at updated_at title language'),
 ('ask_conversations','INSERT','id user_id title intent language'),
 ('ask_conversations','UPDATE','archived_at'),
 ('ask_conversations','DELETE',''),
 ('ask_messages','SELECT','id conversation_id user_id created_at role body structured_payload response_language'),
 ('ask_messages','INSERT','user_id conversation_id role body structured_payload response_language')
), targets as (
 select r.*,c.oid,c.relrowsecurity,
  case operation when 'DELETE' then 'd' when 'UPDATE' then 'w' when 'INSERT' then 'a' else 'r' end as cmd
 from required r left join pg_class c on c.relname=r.relation and c.relnamespace='public'::regnamespace
)
select relation, operation, fields,case
 when oid is null then 'missing_relation'
 when not relrowsecurity then 'review_rls'
 when has_table_privilege('anon',oid,operation)
   or (case when operation='DELETE' then false
       else has_any_column_privilege('anon',oid,operation) end) then 'review_anonymous_grants'
 when operation='DELETE' and not has_table_privilege('authenticated',oid,'DELETE') then 'missing_role_grant'
 when operation<>'DELETE' and exists (
   select from unnest(string_to_array(fields,' ')) f
   where not exists(select from pg_attribute a where a.attrelid=t.oid and a.attname=f and a.attnum>0
    and not a.attisdropped and has_column_privilege('authenticated',t.oid,a.attnum,t.operation))
 ) then 'missing_field_or_grant'
 when relation='ask_conversations' and operation='DELETE' and not exists(
   select from pg_constraint fk join pg_class child on child.oid=fk.conrelid
   where child.relnamespace='public'::regnamespace and child.relname='ask_messages'
    and fk.contype='f' and fk.confrelid=t.oid and fk.convalidated and fk.confdeltype='c'
    and cardinality(fk.conkey)=2
    and exists(select from unnest(fk.conkey,fk.confkey) as pair(k,f)
       join pg_attribute x on x.attrelid=fk.conrelid and x.attnum=k and x.attname='user_id' and x.attnotnull
       join pg_attribute y on y.attrelid=t.oid and y.attnum=f and y.attname='user_id' and y.attnotnull)
    and exists(select from unnest(fk.conkey,fk.confkey) as pair(k,f)
       join pg_attribute x on x.attrelid=fk.conrelid and x.attnum=k and x.attname='conversation_id' and x.attnotnull
       join pg_attribute y on y.attrelid=t.oid and y.attnum=f and y.attname='id')
 ) then 'review_cascade'
 when not exists (select from pg_policy p where p.polrelid=t.oid and p.polpermissive
   and p.polcmd::text in ('*',t.cmd) and (0=any(p.polroles) or 'authenticated'::regrole::oid=any(p.polroles)))
   then 'missing_policy'
 else 'test_signed_in' end as next_check
from targets t order by relation,operation,fields;
rollback;
