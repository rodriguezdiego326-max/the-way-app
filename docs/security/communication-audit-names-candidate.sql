-- Build 216 phase 2 candidate. Not deployed; apply after Build 215 in isolated CI.
begin;
do $preflight$
begin
 if md5(pg_get_functiondef('public.communication_audit_history(text,text,uuid,timestamptz,timestamptz,bigint,integer)'::regprocedure)) is distinct from 'd5d7795cc8a886e2512a22f22ff8a7d3' then
  raise exception 'build216_audit_history_baseline_changed';
 end if;
end
$preflight$;

-- This is a display-only lookup, not an identity or role assertion.
-- Names are current profile labels, not historical snapshots. Only current,
-- active App Owners with an existing, non-deleted account are eligible.
-- In particular, a consent-change trigger can record an ordinary user's
-- authenticated context; do not resolve that user's name.
create function private.communication_audit_owner_display_name(p_actor uuid)
returns text language sql stable security invoker set search_path='' as $name$
 select case when char_length(btrim(p.display_name)) between 1 and 100
  and p.display_name !~ '[[:cntrl:]@]'
  and p.display_name !~ U&'[\202A-\202E\2066-\2069]'
  then btrim(p.display_name) else null end
 from public.profiles p
 join auth.users u on u.id=p.id and u.deleted_at is null
 where p.id=p_actor and exists (
  select 1 from private.app_admins a where a.profile_id=p.id and a.active and a.role='APP_OWNER'
 )
$name$;
revoke all on function private.communication_audit_owner_display_name(uuid) from public,anon,authenticated,service_role;

-- Preserve signature, ACL, MFA check, original immutable identifiers,
-- pagination, filters and production delivery lock response. No new public
-- RPC, no name search, no caller-supplied list of profile IDs.
create or replace function public.communication_audit_history(
 p_channel text default null, p_event text default null, p_actor uuid default null,
 p_from timestamptz default null, p_until timestamptz default null,
 p_before_id bigint default null, p_limit integer default 50
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.communication_live_owner_session();
 if p_limit is null or p_limit not between 1 and 100
 or (p_before_id is not null and p_before_id<=0)
 or (p_channel is not null and p_channel not in ('in_app','email','push','control'))
 or (p_event is not null and p_event not in ('draft_created','draft_revised','draft_archived','plan_prepared','plan_cancelled','plan_reviewed','publication_reviewed','publication_armed','publication_published','publication_withdrawn','push_reviewed','push_rehearsed','owner_external_test_status','owner_branded_email_status','campaign_paused','campaign_resumed'))
 or (p_from is not null and p_until is not null and p_from>=p_until)
 then raise exception 'invalid_audit_filter' using errcode='22023';end if;
 with page as (
  select id,recorded_at,actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id
  from private.communication_audit_events a
  where (p_channel is null or a.channel=p_channel)
    and (p_event is null or a.event_type=p_event)
    and (p_actor is null or a.actor_id=p_actor)
    and (p_from is null or a.recorded_at>=p_from)
    and (p_until is null or a.recorded_at<p_until)
    and (p_before_id is null or a.id<p_before_id)
  order by id desc limit (p_limit+1)
 ), visible as (select * from page order by id desc limit p_limit)
 select jsonb_build_object(
  'events',coalesce((
   select jsonb_agg(to_jsonb(v)||jsonb_build_object(
    'id',v.id::text,
    'actor_display_name',private.communication_audit_owner_display_name(v.actor_id),
    'campaign_owner_display_name',private.communication_audit_owner_display_name(v.campaign_owner_id)
   ) order by v.id desc) from visible v
  ),'[]'::jsonb),
  'next_before_id',case when (select count(*) from page)>p_limit then (select min(id)::text from visible) else null end,
  'scope','app_owner','production_delivery_enabled',false
 ) into result;
 return result;
end;
$$;
revoke all on function public.communication_audit_history(text,text,uuid,timestamptz,timestamptz,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.communication_audit_history(text,text,uuid,timestamptz,timestamptz,bigint,integer) to authenticated;
commit;
