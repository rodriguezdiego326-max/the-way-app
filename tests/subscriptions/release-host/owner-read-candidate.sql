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
