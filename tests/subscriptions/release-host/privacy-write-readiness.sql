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
 -- Owner checks alone do not establish that a login is still active.
 -- Require the reviewed restrictive policy across all profile actions.
 -- Read with the family and Ask catalogs covering the underlying session checks.
 when relation='profiles' and not exists (
   select from pg_policy p join pg_proc guard on guard.oid=to_regprocedure('private.staging_export_actor()')
   where p.polrelid=t.oid and not p.polpermissive and p.polcmd='*'
    and p.polroles=array['authenticated'::regrole::oid]
    and pg_get_expr(p.polqual,t.oid)='(id = ( SELECT private.staging_export_actor() AS staging_export_actor))'
    and pg_get_expr(p.polwithcheck,t.oid)='(id = ( SELECT private.staging_export_actor() AS staging_export_actor))'
    and guard.proowner='postgres'::regrole and guard.prosecdef and guard.provolatile='s'
    and guard.proconfig=array['search_path=""'] and guard.prorettype='uuid'::regtype
    and encode(sha256(convert_to(guard.prosrc,'UTF8')),'hex')='f9651e35283d46b7896c3190065d1435d698608c2b161ace2db4f1efe7220ed9'
    and has_function_privilege('authenticated',guard.oid,'EXECUTE')
    and not has_function_privilege('anon',guard.oid,'EXECUTE')
 ) then 'review_profile_session'
 else 'test_signed_in' end as next_check
from targets t order by relation,operation,fields;
rollback;
