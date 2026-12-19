-- Catalog only. Identify operations worth testing in a disposable account.
-- Neither role privileges nor policy presence prove correct ownership checks.
begin read only;
set local search_path=pg_catalog;
with required(relation,operation,fields) as (values
 ('profiles','UPDATE','ai_processing_consent ai_processing_consent_at ai_processing_consent_version'),
 ('profiles','UPDATE','memory_enabled'),
 ('memories','SELECT','id user_id active category content source sensitivity user_confirmed created_at'),
 ('memories','UPDATE','active'),
 ('memories','DELETE','')
), targets as (
 select r.*,c.oid,c.relrowsecurity,
  case operation when 'DELETE' then 'd' when 'UPDATE' then 'w' else 'r' end as cmd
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
 when not exists (select from pg_policy p where p.polrelid=t.oid and p.polpermissive
   and p.polcmd::text in ('*',t.cmd) and (0=any(p.polroles) or 'authenticated'::regrole::oid=any(p.polroles)))
   then 'missing_policy'
 else 'test_signed_in' end as next_check
from targets t order by relation,operation,fields;
rollback;
