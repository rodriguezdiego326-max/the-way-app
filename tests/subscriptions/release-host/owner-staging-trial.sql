-- Only for the known Staging V2 schema. Uses invented rows in an
-- exception subtransaction inside an outer rollback. No remote calls.
begin;
set local lock_timeout='1s';
set local statement_timeout='12s';
set local search_path=pg_catalog;
do $trial$
declare
 actor uuid:=gen_random_uuid(); login uuid:=gen_random_uuid(); weak uuid:=gen_random_uuid();
 ended uuid:=gen_random_uuid(); title_id text:=gen_random_uuid()::text;
 a jsonb; u jsonb; denied int:=0; attempt int; report jsonb;
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'busy'; end if;
 if billing_candidate.release_enabled() is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued'))
 or exists(select from pg_trigger where not tgisinternal and tgrelid in
 ('billing_candidate.purchase_binding_config'::regclass,'auth.users'::regclass,'auth.sessions'::regclass,'public.profiles'::regclass))
 then raise exception 'review non-idle environment'; end if;
 if to_regnamespace('solapath_owner_read') is not null or to_regprocedure('public.solapath_owner_snapshot(text)') is not null
 or exists(select from pg_trigger where not tgisinternal and tgrelid in
 ('private.app_admins'::regclass,'public.library_sources'::regclass,'public.library_authors'::regclass,
 'public.ai_usage_log'::regclass,'public.source_chunks'::regclass))
 or exists(select from public.library_sources) or exists(select from public.library_authors)
 or exists(select from public.source_chunks) or exists(select from public.ai_usage_log)
 then raise exception 'requires empty staging fixtures and no installed preview'; end if;
 begin
  execute $candidate$
-- Candidate for the disposable Auth rehearsal. Requires the session bridge,
-- owner registry, Ask log schema and verified source metadata. No table grants.
create schema solapath_owner_read;
revoke all on schema solapath_owner_read from public,anon,authenticated,service_role;
grant usage on schema solapath_owner_read to authenticated;

create function solapath_owner_read.snapshot(p_view text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 sid uuid := nullif(auth.jwt()->>'session_id','')::uuid;
 result jsonb;
begin
 if actor is null or sid is null or auth.jwt()->>'aal' is distinct from 'aal2'
 or not exists(select from private.app_admins where profile_id=actor and role='APP_OWNER' and active)
 or not exists(select from auth.sessions where id=sid and user_id=actor and aal::text='aal2')
 or billing_candidate.check_active_session(actor,sid) is not true
 then raise exception 'owner access unavailable' using errcode='42501'; end if;
 if p_view='catalog' then
  -- No search string crosses this interface. Return a bounded index of verified metadata only.
  with entries as (
   select s.id::text as id,s.title,s.source_type as kind,s.authority_level as level,
    a.name as author,coalesce(s.chapter,s.section) as section,
    array(select distinct tag from public.source_chunks c cross join lateral unnest(c.doctrine_tags) tag
     where c.source_id=s.id and c.verified and tag ~ '^[a-z0-9_]{1,80}$' order by tag limit 51) as tags
   from public.library_sources s left join public.library_authors a on a.id=s.author_id
   where s.verified and s.content_status='verified' order by s.id limit 101)
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into result from entries e;
  if jsonb_array_length(result)>100 or exists(select from jsonb_array_elements(result) e where jsonb_array_length(e->'tags')>50)
  then raise exception 'preview exceeds bounds'; end if;
 elsif p_view in ('openai','usage') then
  with sample as (
   select success,request_latency_ms as latency,input_tokens,output_tokens,
    case when model ~ '^[a-zA-Z0-9_.:-]{1,96}$' then model else 'unknown' end as model
   from public.ai_usage_log where p_view='usage' or provider='openai' order by created_at desc,id desc limit 500
  ), models as (select model,count(*) as n from sample group by model)
  select jsonb_build_object('n',count(*),'failed',count(*) filter(where success is false),
    'known',count(success),'samples',count(*) filter(where latency>=0),
    'latency',avg(latency) filter(where latency>=0),
    'input',case when count(input_tokens)=count(*) and min(input_tokens)>=0 then sum(input_tokens) end,
    'output',case when count(output_tokens)=count(*) and min(output_tokens)>=0 then sum(output_tokens) end,
    'models',coalesce((select jsonb_agg(to_jsonb(m) order by m.model) from models m),'[]'::jsonb))
  into result from sample;
 elsif p_view='sources' then
  select to_jsonb(count(*)) into result from public.library_sources where verified and content_status='verified';
 else raise exception 'unsupported owner view' using errcode='22023'; end if;
 return result;
end;
$$;
revoke all on function solapath_owner_read.snapshot(text) from public,anon,authenticated,service_role;
grant execute on function solapath_owner_read.snapshot(text) to authenticated;
create function public.solapath_owner_snapshot(p_view text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select solapath_owner_read.snapshot(p_view)
$$;
revoke all on function public.solapath_owner_snapshot(text) from public,anon,authenticated,service_role;
grant execute on function public.solapath_owner_snapshot(text) to authenticated;

$candidate$;
  if has_function_privilege('anon','public.solapath_owner_snapshot(text)','execute')
  or has_function_privilege('service_role','public.solapath_owner_snapshot(text)','execute')
  or not has_function_privilege('authenticated','public.solapath_owner_snapshot(text)','execute')
  then raise exception 'unexpected grants'; end if;
  insert into auth.users(id) values(actor);
  insert into auth.sessions(id,user_id,aal) values(login,actor,'aal2'),(weak,actor,'aal1');
  insert into auth.sessions(id,user_id,aal,not_after) values(ended,actor,'aal2',now()-interval '1 hour');
  insert into public.profiles(id,display_name) values(actor,'Synthetic QA');
  insert into private.app_admins(profile_id,role,active) values(actor,'APP_OWNER',true);
  insert into public.library_authors(id,name) values(title_id,'Test author');
  insert into public.library_sources(id,title,source_type,authority_level,author_id,verified,content_status,copyright_status,license_type)
   values(title_id,'Included','book',2,title_id,true,'verified','test','test'),
   (title_id||'d','Hidden','book',2,title_id,true,'draft','test','test'),
   (title_id||'u','Hidden','book',2,title_id,false,'verified','test','test');
  insert into public.source_chunks(id,source_id,verified,doctrine_tags)
   values(gen_random_uuid(),title_id,true,array['valid','valid','invalid tag']),
         (gen_random_uuid(),title_id,false,array['hidden']);
  insert into public.ai_usage_log(id,user_id,provider,model,input_tokens,output_tokens,request_latency_ms,success)
   values(gen_random_uuid(),actor,'openai','fixture',3,2,24,true),
         (gen_random_uuid(),actor,'other','unsafe label',null,5,12,false);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',login,'aal','aal2','role','authenticated')::text,true);
  set local role authenticated;
  a:=public.solapath_owner_snapshot('catalog');
  if a is distinct from jsonb_build_array(jsonb_build_object('id',title_id,'author','Test author','title','Included','kind','book','section',null,'level',2,'tags',array['valid']))
    or public.solapath_owner_snapshot('sources') is distinct from '1'::jsonb then raise exception 'catalog mismatch'; end if;
  u:=public.solapath_owner_snapshot('usage');
  if u is distinct from '{"n":2,"known":2,"failed":1,"samples":2,"latency":18,"input":null,"output":7,"models":[{"model":"fixture","n":1},{"model":"unknown","n":1}]}'::jsonb
   or public.solapath_owner_snapshot('openai') is distinct from '{"n":1,"known":1,"failed":0,"samples":1,"latency":24,"input":3,"output":2,"models":[{"model":"fixture","n":1}]}'::jsonb
   then raise exception 'metrics mismatch'; end if;
  begin
   perform public.solapath_owner_snapshot('raw');
   raise exception 'unexpected view';
  exception when invalid_parameter_value then if sqlerrm<>'unsupported owner view' then raise; end if; end;
  reset role;
  -- Neither excessive metadata nor oversized tag lists may be silently truncated.
  insert into public.source_chunks(id,source_id,verified,doctrine_tags)
    values(gen_random_uuid(),title_id,true,array(select 'test_'||n from generate_series(1,50) n));
  set local role authenticated;
  begin
   perform public.solapath_owner_snapshot('catalog');
   raise exception 'long tags not rejected';
  exception when raise_exception then if sqlerrm<>'preview exceeds bounds' then raise; end if; end;
  reset role;
  delete from public.source_chunks where source_id=title_id and cardinality(doctrine_tags)=50;
  insert into public.library_sources(id,title,source_type,authority_level,verified,content_status,copyright_status,license_type)
    select title_id||'test'||n,'Synthetic','book',2,true,'verified','test','test' from generate_series(1,99) n;
  set local role authenticated;
  if jsonb_array_length(public.solapath_owner_snapshot('catalog')) is distinct from 100 then raise exception 'full catalog'; end if;
  reset role;
  insert into public.library_sources(id,title,source_type,authority_level,verified,content_status,copyright_status,license_type)
    values(title_id||'extra','Additional','book',2,true,'verified','test','test');
  set local role authenticated;
  begin
   perform public.solapath_owner_snapshot('catalog');
   raise exception 'oversized catalog not rejected';
  exception when raise_exception then if sqlerrm<>'preview exceeds bounds' then raise; end if; end;
  reset role;
  insert into public.ai_usage_log(id,user_id,provider,model,input_tokens,output_tokens,request_latency_ms,success,created_at)
    select gen_random_uuid(),actor,'other','batch',1,2,3,true,statement_timestamp()+n*interval '1 second' from generate_series(1,500) n;
  set local role authenticated;
  if public.solapath_owner_snapshot('usage') is distinct from
    '{"n":500,"known":500,"failed":0,"samples":500,"latency":3,"input":500,"output":1000,"models":[{"model":"batch","n":500}]}'::jsonb
   or public.solapath_owner_snapshot('openai')->'n' is distinct from '1'::jsonb then raise exception 'sample bounds'; end if;
  reset role;
  for attempt in 1..6 loop
   if attempt=5 then update private.app_admins set active=false where profile_id=actor; end if;
   if attempt=6 then update private.app_admins set active=true,role='APP_ADMIN' where profile_id=actor; end if;
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',
    case attempt when 2 then weak when 3 then ended when 4 then gen_random_uuid() else login end,
    'aal',case when attempt=1 then 'aal1' else 'aal2' end,'role','authenticated')::text,true);
   set local role authenticated;
   begin
    perform public.solapath_owner_snapshot('usage');
    raise exception 'unexpected access on %',attempt;
   exception when insufficient_privilege then
    if sqlerrm<>'owner access unavailable' then raise; end if;
    denied:=denied+1;
   end;
   reset role;
  end loop;
  if denied<>6 then raise exception 'denial coverage'; end if;
  report:=jsonb_build_object('catalog',true,'usage',true,'openai',true,'sources',true,
    'bounds',true,'grants',true,'unsupported_rejected',true,'denied',denied);
  raise exception using errcode='P7142',message='rollback complete trial';
 exception when sqlstate 'P7142' then
  if sqlerrm<>'rollback complete trial' then raise; end if;
 end;
 if billing_candidate.release_enabled() is not false
  or to_regnamespace('solapath_owner_read') is not null or to_regprocedure('public.solapath_owner_snapshot(text)') is not null
  or exists(select from auth.users where id=actor) or exists(select from auth.sessions where user_id=actor)
  or exists(select from private.app_admins where profile_id=actor) or exists(select from public.profiles where id=actor)
  or exists(select from public.library_sources) or exists(select from public.library_authors)
  or exists(select from public.source_chunks) or exists(select from public.ai_usage_log)
 then raise exception 'baseline not restored'; end if;
 perform set_config('solapath.staging_result',report::text,true);
end;
$trial$;
select current_setting('solapath.staging_result')::jsonb as rolled_back;
rollback;
