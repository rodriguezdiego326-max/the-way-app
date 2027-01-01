-- Build 215 combined candidate; explicit atomic schema transaction.
BEGIN;

-- Source: communication-audit-candidate.sql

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


-- Source: communication-pause-candidate.sql
create table private.communication_global_control (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default true,
 generation uuid not null default gen_random_uuid(),
 changed_at timestamptz not null default clock_timestamp()
);
alter table private.communication_global_control enable row level security;
revoke all on private.communication_global_control from public,anon,authenticated,service_role;
insert into private.communication_global_control(singleton) values(true);

-- All execution paths acquire this shared row lock before any existing
-- campaign locks. Pause/resume takes an exclusive lock on the same row.
-- Missing row fails closed. No client callable bypass.
create function private.communication_campaign_open()
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare v boolean;
begin
 select not paused into v from private.communication_global_control where singleton for share;
 return coalesce(v,false);
end;
$$;
create function private.communication_require_campaign_open()
returns void language plpgsql volatile security definer set search_path='' as $$
begin
 if not private.communication_campaign_open() then
  raise exception 'administrative_campaigns_paused' using errcode='42501';
 end if;
end;
$$;
revoke all on function private.communication_campaign_open(),private.communication_require_campaign_open() from public,anon,authenticated,service_role;

-- Patch exactly the inspected Build 214 function bodies; fail closed if any
-- definitions have drifted. CREATE OR REPLACE preserves existing identity,
-- ownership, ACLs and authorization/consent/duplicate checks.
-- Exact source fingerprints are a compatibility guard, not a security hash.
do $gate$
declare r record; definition text; guarded text; anchor text:=E'\nbegin\n'; insert_text text; oid_value regprocedure;
begin
 for r in select * from (values
  ('public.communication_branded_owner_arm(boolean,text)','6e05c7ffdb7171be694d27d934637b1d','require'),
  ('public.communication_branded_owner_claim(uuid,uuid,text)','ba7ec5ccc5f4939b2af334c627ade9b8','claim'),
  ('public.communication_branded_owner_reserve(uuid,integer,text,boolean,text)','eff31792f0faca5aee7d77464d94adb9','require'),
  ('public.communication_external_claim(uuid,uuid)','5c7c32d69d2332686521127f6ca247bf','claim'),
  ('public.communication_external_reserve(uuid,integer,text,uuid,boolean)','1aef3dfd78b9d6bbbe78c968eb3a1629','require'),
  ('public.communication_external_set_enabled(boolean)','6f6a29d03c3e8c22d02772d334680d4c','enable'),
  ('public.communication_in_app_pilot_publish(uuid,text,integer,boolean)','27c05c2d13dc1b027eed32e5f95b1bb9','require'),
  ('public.communication_in_app_pilot_set_enabled(boolean)','91dec5daaffafd190e167cd92b82e6d2','enable'),
  ('public.communication_in_app_publication_arm(uuid,boolean)','a6146f2dc3afff88ff1c5bcf9ed9084c','require'),
  ('public.communication_in_app_publication_publish(uuid,integer,integer,boolean)','d3a1499542ffa56c6285b72cebf30797','require'),
  ('public.communication_in_app_publication_review(uuid,integer)','3b86dfe4b8bcdeee0f3f114171d45f2b','require'),
  ('public.communication_push_rehearse(uuid,integer,integer,boolean)','4e187834d5cd4b0cbef022c5f3c20ed3','require'),
  ('public.communication_push_review(uuid,integer)','a6692b59a8d1832aa2fe62c85076bfb0','require'),
  ('public.communication_test_create(uuid,integer,text,boolean)','fb64c7c3ae64412b18a2895f4858a072','require'),
  ('public.communication_test_set_enabled(boolean)','8b21e3adcf1d697c26d348dd94225193','enable')
 ) as f(signature,fingerprint,kind)
 loop
  oid_value:=to_regprocedure(r.signature);
  if oid_value is null then raise exception 'missing campaign gate target: %',r.signature;end if;
  definition:=pg_get_functiondef(oid_value);
  if md5(definition)<>r.fingerprint then raise exception 'campaign function drift: %',r.signature;end if;
  if position(anchor in definition)=0 or
   position(anchor in substring(definition from position(anchor in definition)+length(anchor)))>0
  then raise exception 'ambiguous campaign gate anchor: %',r.signature;end if;
  insert_text:=case r.kind
   when 'claim' then ' if not private.communication_campaign_open() then return null;end if;'
   when 'enable' then ' if p_enabled is distinct from false then perform private.communication_require_campaign_open();end if;'
   else ' perform private.communication_require_campaign_open();'
  end;
  guarded:=replace(definition,anchor,anchor||insert_text||E'\n');
  execute guarded;
 end loop;
end;
$gate$;

-- Caller holds exclusive global lock (or migration has quiesced workers).
-- Disable legacy authorizations; invalidate stale publication and push reviews.
-- Never change opt-ins, mailing address, transactional mail/push, or published receipts.
create function private.communication_clear_campaign_authorizations()
returns void language plpgsql security definer set search_path='' as $$
begin
 update private.communication_in_app_publication_control set armed_owner=null,armed_session=null,armed_preview=null,expires_at=null where singleton;
 if not found then raise exception 'publication_control_unavailable';end if;
 update private.communication_branded_owner_control set owner_id=null,session_id=null,expires_at=null,footer_hash=null where singleton;
 if not found then raise exception 'branded_control_unavailable';end if;
 update private.communication_external_control set enabled=false where singleton;
 if not found then raise exception 'external_control_unavailable';end if;
 update private.communication_in_app_pilot_control set enabled=false where singleton;
 if not found then raise exception 'pilot_control_unavailable';end if;
 update private.communication_test_control set enabled=false,updated_at=clock_timestamp() where singleton;
 if not found then raise exception 'test_control_unavailable';end if;
 -- Explicit predicates cover every valid preview (id is NOT NULL) while
 -- retaining Supabase's safety check for DELETE without WHERE.
 delete from private.communication_in_app_publication_previews where id is not null;
 delete from private.communication_push_reviews where id is not null;
 -- Claimed/attempting rows are intentionally not altered; existing result
 -- recording functions must remain callable to reconcile provider outcomes.
 update private.communication_external_tests set status='blocked',finished_at=clock_timestamp() where status='reserved';
 update private.communication_branded_owner_attempts set status='blocked',finished_at=clock_timestamp() where status='reserved';
end;
$$;
revoke all on function private.communication_clear_campaign_authorizations() from public,anon,authenticated,service_role;

create function public.communication_global_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c private.communication_global_control%rowtype;
begin
 perform private.communication_live_owner_session();
 select * into c from private.communication_global_control where singleton;
 if not found then raise exception 'global_control_unavailable';end if;
 return jsonb_build_object('paused',c.paused,'generation',c.generation,'changed_at',c.changed_at,
 'production_email_enabled',false,'production_push_enabled',false);
end;
$$;

create function public.communication_global_set_paused(p_paused boolean,p_expected_generation uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.communication_global_control%rowtype; actor uuid;
begin
 perform private.communication_live_owner_session();
 actor:=auth.uid();
 if p_paused is null or p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 select * into c from private.communication_global_control where singleton for update;
 if not found then raise exception 'global_control_unavailable';end if;
 -- Emergency pause is safe even from a stale screen. Resume must match
 -- the exact observed generation and a currently paused state.
 if not p_paused and (not c.paused or p_expected_generation is distinct from c.generation) then
  -- A stale operator confirmation is not a transient serialization failure.
  raise exception 'refresh_global_control_required' using errcode='22023';end if;
 if c.paused is distinct from p_paused then
  perform private.communication_clear_campaign_authorizations();
  update private.communication_global_control set paused=p_paused,generation=gen_random_uuid(),changed_at=clock_timestamp()
   where singleton returning * into c;
  insert into private.communication_audit_events
   (actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
  values(actor,'authenticated_context',actor,null,null,'control',
   case when p_paused then 'campaign_paused' else 'campaign_resumed' end,'recorded',c.generation);
 end if;
 return jsonb_build_object('paused',c.paused,'generation',c.generation,'changed_at',c.changed_at,
 'production_email_enabled',false,'production_push_enabled',false);
end;
$$;
revoke all on function public.communication_global_status(),public.communication_global_set_paused(boolean,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.communication_global_status(),public.communication_global_set_paused(boolean,uuid,boolean) to authenticated;
-- Initial installation is paused and invalidates outstanding authorizations.
select private.communication_clear_campaign_authorizations();

-- Source: communication-duplicate-guard-candidate.sql
lock table private.communication_external_tests, private.communication_branded_owner_attempts in share row exclusive mode;

-- One unresolved owner-test attempt per owner + draft + channel across
-- revisions, languages and plain/branded email paths. This is deliberately
-- stricter than the existing immutable per-revision attempt constraints.
create table private.communication_owner_test_guard (
 owner_id uuid not null references auth.users(id) on delete cascade,
 draft_id uuid not null,
 channel text not null check(channel in ('email','push')),
 source_kind text not null check(source_kind in ('external','branded')),
 source_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(owner_id,draft_id,channel),
 unique(source_kind,source_id),
 check(source_kind<>'branded' or channel='email')
);
alter table private.communication_owner_test_guard enable row level security;
revoke all on private.communication_owner_test_guard from public,anon,authenticated,service_role;

-- Fail atomically if historical unresolved attempts overlap. Do not erase,
-- guess or automatically resolve ambiguous outcomes during migration.
insert into private.communication_owner_test_guard(owner_id,draft_id,channel,source_kind,source_id)
select owner_id,draft_id,channel,'external',id from private.communication_external_tests
 where status in ('reserved','attempting','unknown')
union all
select owner_id,draft_id,'email','branded',id from private.communication_branded_owner_attempts
 where status in ('reserved','attempting','unknown');

create function private.communication_owner_test_guard_transition()
returns trigger language plpgsql security definer set search_path='' as $$
declare mode_name text; channel_name text; acquired uuid;
begin
 if tg_table_schema<>'private' then raise exception 'invalid_guard_source';end if;
 if tg_table_name='communication_external_tests' then mode_name:='external';channel_name:=new.channel;
 elsif tg_table_name='communication_branded_owner_attempts' then mode_name:='branded';channel_name:='email';
 else raise exception 'invalid_guard_source';end if;
 if tg_op='INSERT' then
  if new.status<>'reserved' then raise exception 'reservation_required' using errcode='42501';end if;
  insert into private.communication_owner_test_guard(owner_id,draft_id,channel,source_kind,source_id)
   values(new.owner_id,new.draft_id,channel_name,mode_name,new.id)
   on conflict(owner_id,draft_id,channel) do nothing returning source_id into acquired;
  if acquired is null then raise exception 'unresolved_owner_test' using errcode='42501';end if;
  return new;
 end if;
 if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
  or new.draft_id is distinct from old.draft_id or new.draft_revision is distinct from old.draft_revision
  or new.language is distinct from old.language then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 if mode_name='external' then
  if new.channel is distinct from old.channel then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 end if;
 if new.status is not distinct from old.status then return new;end if;
 if not ((old.status='reserved' and new.status in ('attempting','blocked'))
     or (old.status='attempting' and new.status in ('accepted','failed','unknown'))) then
  raise exception 'invalid_attempt_transition' using errcode='42501';
 end if;
 if new.status in ('accepted','failed','blocked') then
  delete from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 else
  perform 1 from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 end if;
 return new;
end;
$$;
revoke all on function private.communication_owner_test_guard_transition() from public,anon,authenticated,service_role;
-- AFTER insert is intentional: no orphan guard for an INSERT ... ON CONFLICT
-- DO NOTHING, and the claim is acquired before the reservation transaction commits.
create trigger communication_owner_test_guard_external after insert or update on private.communication_external_tests
 for each row execute function private.communication_owner_test_guard_transition();
create trigger communication_owner_test_guard_branded after insert or update on private.communication_branded_owner_attempts
 for each row execute function private.communication_owner_test_guard_transition();

-- Idempotent outcome recording: retry of the same DATABASE result write
-- is safe, never retry a provider call. Conflicting terminal results cannot
-- overwrite history. Preserve existing service-only ACLs and function identity.
create or replace function public.communication_external_record(p_id uuid,p_owner_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('accepted','failed','unknown') then raise exception 'invalid_result' using errcode='22023';end if;
 update private.communication_external_tests set status=p_status,finished_at=clock_timestamp()
 where id=p_id and owner_id=p_owner_id and status='attempting';
 if found then return true;end if;
 return exists(select 1 from private.communication_external_tests where id=p_id and owner_id=p_owner_id and status=p_status);
end;
$$;
create or replace function public.communication_branded_owner_record(p_id uuid,p_owner_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('accepted','failed','unknown') then raise exception 'invalid_result' using errcode='22023';end if;
 update private.communication_branded_owner_attempts set status=p_status,finished_at=clock_timestamp()
 where id=p_id and owner_id=p_owner_id and status='attempting';
 if found then return true;end if;
 return exists(select 1 from private.communication_branded_owner_attempts where id=p_id and owner_id=p_owner_id and status=p_status);
end;
$$;
revoke all on function public.communication_external_record(uuid,uuid,text),public.communication_branded_owner_record(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.communication_external_record(uuid,uuid,text),public.communication_branded_owner_record(uuid,uuid,text) to service_role;


COMMIT;
