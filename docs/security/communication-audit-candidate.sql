-- Build 215 staging candidate, NOT an applied migration.
-- Requires the Build 214 schema. Run as a single transaction in staging.
begin;

create table private.communication_audit_events (
 id bigint generated always as identity primary key,
 recorded_at timestamptz not null default clock_timestamp(),
 actor_id uuid,
 actor_kind text not null check(actor_kind in ('authenticated_context','backend_context')),
 campaign_owner_id uuid,
 draft_id uuid,
 revision integer check(revision>0),
 channel text not null check(channel in ('in_app','email','push','control')),
 event_type text not null check(event_type in (
  'draft_created','draft_revised','draft_archived','plan_prepared','plan_cancelled',
  'plan_reviewed','publication_reviewed','publication_armed','publication_published',
  'publication_withdrawn','push_reviewed','push_rehearsed',
  'owner_external_test_status','owner_branded_email_status','campaign_paused','campaign_resumed'
 )),
 outcome text not null check(outcome in ('recorded','no_send','published','withdrawn',
  'reserved','attempting','accepted','failed','unknown','blocked')),
 source_id uuid not null,
 check((actor_id is null)=(actor_kind='backend_context')),
 check((channel='control' and draft_id is null and revision is null and event_type in ('campaign_paused','campaign_resumed')) or
 (channel<>'control' and draft_id is not null and revision is not null and event_type not in ('campaign_paused','campaign_resumed')))
);
alter table private.communication_audit_events enable row level security;
revoke all on private.communication_audit_events from public,anon,authenticated,service_role;
revoke all on sequence private.communication_audit_events_id_seq from public,anon,authenticated,service_role;
create index communication_audit_channel_idx on private.communication_audit_events(channel,id desc);
create index communication_audit_event_idx on private.communication_audit_events(event_type,id desc);
create index communication_audit_actor_idx on private.communication_audit_events(actor_id,id desc);
create index communication_audit_time_idx on private.communication_audit_events(recorded_at);

-- No exposed write RPC. Record only successful transactional state changes.
-- Never persist row snapshots, message text, address hashes, tokens, session IDs or recipient data.
-- actor_id is the actual auth context; campaign_owner_id is attribution to the original owner,
-- NOT a claim that the owner personally executed a later backend provider-status update.
create function private.communication_capture_audit()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 d uuid; rev integer; ch text; event_name text; result_name text:='recorded';
 source uuid; owner_ref uuid; plan_ref uuid; actor uuid:=auth.uid();
begin
 if tg_table_schema <> 'private' then raise exception 'invalid_audit_source';end if;
 case tg_table_name
 when 'communication_drafts' then
  d:=new.id; rev:=new.revision; ch:=new.channel; source:=new.id; owner_ref:=new.created_by;
  if tg_op='INSERT' then event_name:='draft_created';
  elsif new.archived and not old.archived then event_name:='draft_archived';
  elsif new.revision is distinct from old.revision then event_name:='draft_revised';
  else return new;end if;
 when 'communication_campaign_plans' then
  d:=new.draft_id; rev:=new.revision; ch:=new.channel; source:=new.id; owner_ref:=new.owner_id;
  if tg_op='INSERT' then event_name:='plan_prepared';
  elsif old.cancelled_at is null and new.cancelled_at is not null then event_name:='plan_cancelled';
  else return new;end if;
 when 'communication_campaign_previews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  d:=new.draft_id; rev:=new.revision; source:=new.id; owner_ref:=new.owner_id;
  select channel into strict ch from private.communication_drafts where id=d;
  event_name:='plan_reviewed';result_name:='no_send';
 when 'communication_in_app_publication_previews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='publication_reviewed';result_name:='no_send';
 when 'communication_in_app_publication_control' then
  if new.armed_preview is null or new.armed_preview is not distinct from old.armed_preview then return new;end if;
  source:=new.armed_preview;owner_ref:=new.armed_owner;
  select plan_id into strict plan_ref from private.communication_in_app_publication_previews where id=source;
  event_name:='publication_armed';result_name:='no_send';
 when 'communication_in_app_publications' then
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  if tg_op='INSERT' then event_name:='publication_published';result_name:='published';
  elsif old.withdrawn_at is null and new.withdrawn_at is not null then event_name:='publication_withdrawn';result_name:='withdrawn';
  else return new;end if;
 when 'communication_push_reviews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='push_reviewed';result_name:='no_send';
 when 'communication_push_rehearsals' then
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='push_rehearsed';result_name:='no_send';
 when 'communication_external_tests' then
  if tg_op='UPDATE' then if new.status is not distinct from old.status then return new;end if;end if;
  d:=new.draft_id;rev:=new.draft_revision;ch:=new.channel;source:=new.id;owner_ref:=new.owner_id;
  event_name:='owner_external_test_status';result_name:=new.status;
 when 'communication_branded_owner_attempts' then
  if tg_op='UPDATE' then if new.status is not distinct from old.status then return new;end if;end if;
  d:=new.draft_id;rev:=new.draft_revision;ch:='email';source:=new.id;owner_ref:=new.owner_id;
  event_name:='owner_branded_email_status';result_name:=new.status;
 else raise exception 'invalid_audit_source';
 end case;
 if plan_ref is not null then
  select draft_id,revision,channel into strict d,rev,ch
  from private.communication_campaign_plans where id=plan_ref;
 end if;
 insert into private.communication_audit_events
 (actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
 values(actor,case when actor is null then 'backend_context' else 'authenticated_context' end,
 owner_ref,d,rev,ch,event_name,result_name,source);
 return new;
end;
$$;
revoke all on function private.communication_capture_audit() from public,anon,authenticated,service_role;

create trigger communication_audit_drafts after insert or update on private.communication_drafts for each row execute function private.communication_capture_audit();
create trigger communication_audit_plans after insert or update on private.communication_campaign_plans for each row execute function private.communication_capture_audit();
create trigger communication_audit_plan_reviews after insert or update on private.communication_campaign_previews for each row execute function private.communication_capture_audit();
create trigger communication_audit_publication_reviews after insert or update on private.communication_in_app_publication_previews for each row execute function private.communication_capture_audit();
create trigger communication_audit_publication_arm after update on private.communication_in_app_publication_control for each row execute function private.communication_capture_audit();
create trigger communication_audit_publications after insert or update on private.communication_in_app_publications for each row execute function private.communication_capture_audit();
create trigger communication_audit_push_reviews after insert or update on private.communication_push_reviews for each row execute function private.communication_capture_audit();
create trigger communication_audit_push_rehearsals after insert on private.communication_push_rehearsals for each row execute function private.communication_capture_audit();
create trigger communication_audit_external_tests after insert or update on private.communication_external_tests for each row execute function private.communication_capture_audit();
create trigger communication_audit_branded_tests after insert or update on private.communication_branded_owner_attempts for each row execute function private.communication_capture_audit();

-- Application roles cannot mutate or truncate records; also reject accidental
-- update/delete/truncate by ordinary privileged SQL. The database owner can
-- still disable/drop triggers: this is not an external tamper-proof ledger.
create function private.communication_reject_audit_mutation()
returns trigger language plpgsql set search_path='' as $$
begin raise exception 'audit_is_append_only' using errcode='42501';end;
$$;
revoke all on function private.communication_reject_audit_mutation() from public,anon,authenticated,service_role;
create trigger communication_audit_immutable before update or delete or truncate on private.communication_audit_events for each statement execute function private.communication_reject_audit_mutation();

-- Owner-wide view of audited events, deliberately not available to church-level admins.
-- Bounded keyset paging; cursor is returned as decimal text, not a JS number.
-- Date bounds are inclusive start, exclusive end, both timestamptz.
create function public.communication_audit_history(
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
  'events',coalesce((select jsonb_agg(to_jsonb(v)||jsonb_build_object('id',v.id::text) order by v.id desc) from visible v),'[]'::jsonb),
  'next_before_id',case when (select count(*) from page)>p_limit then (select min(id)::text from visible) else null end,
  'scope','app_owner','production_delivery_enabled',false
 ) into result;
 return result;
end;
$$;
revoke all on function public.communication_audit_history(text,text,uuid,timestamptz,timestamptz,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.communication_audit_history(text,text,uuid,timestamptz,timestamptz,bigint,integer) to authenticated;

commit;
