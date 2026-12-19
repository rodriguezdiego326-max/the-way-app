-- Only catalog fields and role permissions. Never inspect saved content.
begin read only;
set local search_path=pg_catalog;
with expected(relation,cols) as (values
 ('profiles','id memory_enabled ai_processing_consent ai_processing_consent_version'),
 ('memories','id user_id category content active created_at'),
 ('bible_notes','user_id id book chapter verse_start verse_end title content created_at'),
 ('bible_reading_history','user_id id book chapter verse updated_at'),
 ('bible_bookmarks','user_id id book chapter verse_start verse_end label created_at'),
 ('bible_highlights','user_id id book chapter verse_start verse_end selected_text created_at'),
 ('walks','user_id id passage_reference reading_objective status created_at'),
 ('prayers','user_id id title description related_scripture status created_at'),
 ('ask_conversations','user_id id title intent created_at archived_at')
), access as (
 select relation,c.oid,c.relrowsecurity,c.relkind,
 array(select field from unnest(string_to_array(cols,' ')) field
    where not exists(select from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped and a.attname=field
      and has_column_privilege('authenticated',a.attrelid,a.attnum,'SELECT'))) as unreadable
 from expected left join pg_class c on c.relname=relation and c.relnamespace='public'::regnamespace
)
select relation,case
 when oid is null then 'missing'
 when relkind not in ('r','p') or not relrowsecurity then 'review_rls'
 when has_any_column_privilege('anon',oid,'SELECT') then 'review_anonymous_access'
 when cardinality(unreadable)>0 then 'review_fields'
 when not exists(select from pg_policy where polrelid=oid_of_table.oid and polcmd in ('r','*')
  and polpermissive and (0=any(polroles) or 'authenticated'::regrole::oid=any(polroles))) then 'review_policy'
 else 'test_signed_in' end as result,case when oid is not null then unreadable end as unreadable
from access oid_of_table order by relation;
rollback;
