-- Inspect only the database catalog. No question, account, grant or usage rows.
-- A match here does not establish hosted Auth, REST behavior or provider readiness.
begin read only;
set local search_path=pg_catalog;
with required(component,relation,columns_needed,operations) as (values
 ('consent','profiles','id ai_processing_consent ai_processing_consent_version memory_enabled','SELECT'),
 ('request guard','rate_limit_buckets','identifier endpoint tokens last_refill_at','SELECT INSERT UPDATE'),
 ('usage','ai_usage_log','provider model input_tokens output_tokens retrieval_operations request_latency_ms success error_code','INSERT'),
 ('audit','audit_trail','query_id model_version retrieved_source_ids validators_passed validators_failed response_version provider confidence_state source_unavailable warnings','INSERT'),
 ('citations','library_authors','id name','SELECT'),
 ('citations','library_sources','id title source_type authority_level author_id chapter section verified content_status public_domain copyright_status license_type','SELECT'),
 ('citations','source_chunks','source_id verified doctrine_tags','SELECT'),
 ('noncommercial cache','retrieval_cache','cache_key query_normalized retrieval_result hit_count expires_at','SELECT INSERT UPDATE DELETE')
), inventory as (
 select r.*,c.oid,c.relrowsecurity,c.relkind
 from required r left join pg_class c on c.relnamespace='public'::regnamespace and c.relname=r.relation
)
select component,relation,case
 when oid is null then 'missing'
 when relkind not in ('r','p') or not relrowsecurity then 'review_table_security'
 when exists (select from unnest(string_to_array(columns_needed,' ')) col
   where not exists(select from pg_attribute a where a.attrelid=i.oid and a.attname=col and a.attnum>0 and not a.attisdropped))
   then 'review_columns'
 when relation in ('rate_limit_buckets','ai_usage_log','audit_trail') and exists (
   select from unnest(array['anon','authenticated']) r where
    has_table_privilege(r,i.oid,'select,insert,update,delete,truncate,references,trigger')
    or has_any_column_privilege(r,i.oid,'select,insert,update,references')
 ) then 'review_client_access'
 when relation='rate_limit_buckets' and (
    not exists (select from pg_attribute where attrelid=i.oid and attname='tokens'
       and attnotnull and format_type(atttypid,atttypmod) in ('numeric','numeric(12,6)'))
    or not exists (select from pg_attribute where attrelid=i.oid and attname='last_refill_at'
       and attnotnull and atttypid='timestamptz'::regtype)
 ) then 'review_bucket_precision'
 when relation='rate_limit_buckets' and (
    exists (select from unnest(array['identifier','endpoint','tokens','last_refill_at']) col
      where not has_column_privilege('service_role',i.oid,col,'SELECT')
         or not has_column_privilege('service_role',i.oid,col,'INSERT'))
    or exists(select from unnest(array['tokens','last_refill_at']) col
      where not has_column_privilege('service_role',i.oid,col,'UPDATE'))
    -- Only a legacy UUID primary key needs this extra read for PostgREST.
    -- On Staging the primary key is the identifier/endpoint pair itself.
    or exists(select from pg_attribute a where a.attrelid=i.oid and a.attnum>0 and not a.attisdropped and (
       (a.attname='id' and (a.atttypid<>'uuid'::regtype or not exists(
         select from pg_constraint k where k.conrelid=i.oid and k.contype='p' and k.conkey=array[a.attnum])
         or not has_column_privilege('service_role',i.oid,a.attnum,'SELECT')))
       or (a.attname not in ('identifier','endpoint','tokens','last_refill_at','id')
        and has_column_privilege('service_role',i.oid,a.attnum,'SELECT'))
       or (a.attname not in ('identifier','endpoint','tokens','last_refill_at')
        and has_column_privilege('service_role',i.oid,a.attnum,'INSERT'))
       or (a.attname not in ('tokens','last_refill_at')
        and has_column_privilege('service_role',i.oid,a.attnum,'UPDATE'))))
    or has_any_column_privilege('service_role',i.oid,'REFERENCES')
    or has_table_privilege('service_role',i.oid,'DELETE,TRUNCATE,TRIGGER,REFERENCES')
 ) then 'review_service'
 when component='citations' and exists (
   select from unnest(array['anon','authenticated']) r where
    has_table_privilege(r,i.oid,'select,insert,update,delete,truncate,references,trigger')
    or has_any_column_privilege(r,i.oid,'select,insert,update,references')
 ) then 'review_client_access'
 when component='citations' and (
   has_table_privilege('service_role',i.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
   or has_any_column_privilege('service_role',i.oid,'INSERT,UPDATE,REFERENCES')
   or exists (select from pg_attribute a where a.attrelid=i.oid and a.attnum>0 and not a.attisdropped
     and has_column_privilege('service_role',i.oid,a.attname,'SELECT')
       is distinct from (a.attname::text=any(string_to_array(columns_needed,' '))))
 ) then 'review_service'
 when component in ('usage','audit') and (
   has_table_privilege('service_role',i.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
   or has_any_column_privilege('service_role',i.oid,'SELECT,UPDATE,REFERENCES')
   or exists (select from pg_attribute a where a.attrelid=i.oid and a.attnum>0 and not a.attisdropped
     and has_column_privilege('service_role',i.oid,a.attname,'INSERT')
       is distinct from (a.attname::text=any(string_to_array(columns_needed,' '))))
 ) then 'review_service'
 when component='consent' and exists (
   select from unnest(string_to_array(columns_needed,' ')) col
    where not has_column_privilege('service_role',i.oid,col,'SELECT')
 ) then 'review_service'
 when component='noncommercial cache' and exists (select from unnest(string_to_array(operations,' ')) operation
   where not has_table_privilege('service_role',i.oid,operation)) then 'review_service'
 when relation='rate_limit_buckets' and not exists (
   select from pg_index x where x.indrelid=i.oid and x.indisunique and x.indisvalid and x.indisready
     and x.indpred is null and x.indexprs is null and x.indnkeyatts=2
     and (select count(*) from pg_attribute a where a.attrelid=i.oid and a.attname in ('identifier','endpoint')
          and a.attnum in (x.indkey[0],x.indkey[1]))=2
 ) then 'review_bucket_uniqueness'
 else 'catalog_match' end as result
from inventory i order by component,relation;
rollback;
