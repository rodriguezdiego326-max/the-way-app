-- Phase 2B: direct owner-only test dispatch. No bulk queue or scheduler.
create table private.communication_external_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.communication_external_control(singleton,enabled) values(true,false);
create table private.communication_external_tests (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null,
 draft_id uuid not null references private.communication_drafts(id),
 draft_revision integer not null check(draft_revision>0),
 channel text not null check(channel in ('email','push')),
 language text not null check(language in ('en','es')),
 device_id uuid,
 destination_fingerprint text not null,
 status text not null default 'reserved' check(status in ('reserved','attempting','accepted','failed','unknown','blocked')),
 created_at timestamptz not null default clock_timestamp(),
 finished_at timestamptz,
 unique(owner_id,draft_id,draft_revision,channel,language)
);
alter table private.communication_external_control enable row level security;
alter table private.communication_external_tests enable row level security;
revoke all on private.communication_external_control,private.communication_external_tests from public,anon,authenticated,service_role;

create function private.communication_live_owner_session()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare sid uuid; raw text:=auth.jwt()->>'session_id';
begin
 perform private.require_app_owner();
 if raw is null or raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'live_mfa_session_required' using errcode='42501';end if;
 sid:=raw::uuid;
 if not exists(select 1 from auth.sessions s where s.id=sid and s.user_id=auth.uid() and s.aal='aal2' and (s.not_after is null or s.not_after>now())) then raise exception 'live_mfa_session_required' using errcode='42501';end if;
 return sid;
end;
$$;
revoke all on function private.communication_live_owner_session() from public,anon,authenticated,service_role;

create function public.communication_external_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 return jsonb_build_object('enabled',coalesce((select enabled from private.communication_external_control where singleton),false),'bulk_enabled',false);
end;
$$;
create function public.communication_external_set_enabled(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 if p_enabled is null then raise exception 'invalid_value' using errcode='22023';end if;
 update private.communication_external_control set enabled=p_enabled where singleton;
 if not found then raise exception 'control_unavailable';end if;
 return public.communication_external_status();
end;
$$;
create function public.communication_external_history()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 return coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'draft_id',t.draft_id,'draft_revision',t.draft_revision,'channel',t.channel,'language',t.language,'status',case when t.status in ('reserved','attempting') and t.created_at<clock_timestamp()-interval '2 minutes' then 'unknown' else t.status end,'created_at',t.created_at,'finished_at',t.finished_at) order by t.created_at desc,t.id) from
 (select * from private.communication_external_tests where owner_id=auth.uid() order by created_at desc,id limit 30)t),'[]'::jsonb);
end;
$$;

create function public.communication_external_reserve(p_draft_id uuid,p_revision integer,p_language text,p_installation_id uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; u uuid:=auth.uid(); d private.communication_drafts%rowtype; t private.communication_external_tests%rowtype; allowed boolean; destination text; dev uuid; channel_name text;
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true or p_draft_id is null or p_revision is null or p_language is null or p_language not in ('en','es') then raise exception 'invalid_test_request' using errcode='22023';end if;
 select enabled into allowed from private.communication_external_control where singleton for update;
 if allowed is distinct from true then raise exception 'external_tests_paused' using errcode='42501';end if;
 select * into d from private.communication_drafts where id=p_draft_id and revision=p_revision and not archived and channel in ('email','push') for share;
 if not found then raise exception 'draft_conflict_or_wrong_channel' using errcode='22023';end if;
 channel_name:=d.channel;
 if not exists(select 1 from private.communication_preferences c where c.profile_id=u and c.channel=channel_name and c.opted_in) then raise exception 'test_consent_required' using errcode='42501';end if;
 if channel_name='email' then
  if p_installation_id is not null then raise exception 'invalid_destination' using errcode='22023';end if;
  select email into destination from auth.users where id=u and email_confirmed_at is not null and email is not null and email !~ '[[:space:][:cntrl:]]' and email like '%@%';
 else
  select pd.id,pd.token into dev,destination from public.push_devices pd
  where pd.profile_id=u and pd.installation_id=p_installation_id and pd.platform='ios' and pd.environment='production' and pd.enabled and pd.invalidated_at is null
  and exists(select 1 from public.push_preferences x where x.profile_id=u and x.push_enabled);
 end if;
 if destination is null or destination='' then raise exception 'eligible_owner_destination_required' using errcode='42501';end if;
 select * into t from private.communication_external_tests where owner_id=u and draft_id=d.id and draft_revision=d.revision and channel=channel_name and language=p_language;
 if found then return jsonb_build_object('id',t.id,'created',false,'status',case when t.status in ('reserved','attempting') and t.created_at<clock_timestamp()-interval '2 minutes' then 'unknown' else t.status end);end if;
 if (select count(*) from private.communication_external_tests where owner_id=u and created_at>clock_timestamp()-interval '1 hour')>=6 then raise exception 'test_rate_limit' using errcode='22023';end if;
 insert into private.communication_external_tests(owner_id,session_id,draft_id,draft_revision,channel,language,device_id,destination_fingerprint)
 values(u,sid,d.id,d.revision,channel_name,p_language,dev,md5(destination)) returning * into t;
 return jsonb_build_object('id',t.id,'created',true,'status','reserved');
end;
$$;

-- Service-only, single use authorization immediately before the external call.
create function public.communication_external_claim(p_id uuid,p_owner_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare t private.communication_external_tests%rowtype; d private.communication_drafts%rowtype; destination text; allowed boolean;
begin
 select enabled into allowed from private.communication_external_control where singleton for update;
 select * into t from private.communication_external_tests where id=p_id and owner_id=p_owner_id for update;
 if not found or t.status<>'reserved' then return null;end if;
 select * into d from private.communication_drafts where id=t.draft_id and revision=t.draft_revision and not archived and channel=t.channel for share;
 if t.channel='email' then
  select email into destination from auth.users where id=t.owner_id and email_confirmed_at is not null and email is not null and email !~ '[[:space:][:cntrl:]]' and email like '%@%';
 else
  select token into destination from public.push_devices pd where pd.id=t.device_id and pd.profile_id=t.owner_id and pd.platform='ios' and pd.environment='production' and pd.enabled and pd.invalidated_at is null
  and exists(select 1 from public.push_preferences x where x.profile_id=t.owner_id and x.push_enabled);
 end if;
 if allowed is distinct from true or d.id is null or t.created_at<clock_timestamp()-interval '60 seconds'
 or destination is null or md5(destination) is distinct from t.destination_fingerprint
 or not exists(select 1 from private.app_admins a where a.profile_id=t.owner_id and a.active and a.role='APP_OWNER')
 or not exists(select 1 from auth.sessions s where s.id=t.session_id and s.user_id=t.owner_id and s.aal='aal2' and (s.not_after is null or s.not_after>now()))
 or not exists(select 1 from private.communication_preferences c where c.profile_id=t.owner_id and c.channel=t.channel and c.opted_in)
 then update private.communication_external_tests set status='blocked',finished_at=clock_timestamp() where id=t.id;return null;end if;
 update private.communication_external_tests set status='attempting' where id=t.id;
 return jsonb_build_object('id',t.id,'channel',t.channel,'language',t.language,'destination',destination,
 'title',case when t.language='es' then d.title_es else d.title_en end,
 'body',case when t.language='es' then d.body_es else d.body_en end);
end;
$$;
create function public.communication_external_record(p_id uuid,p_owner_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('accepted','failed','unknown') then raise exception 'invalid_result' using errcode='22023';end if;
 update private.communication_external_tests set status=p_status,finished_at=clock_timestamp() where id=p_id and owner_id=p_owner_id and status='attempting';
 return found;
end;
$$;
revoke all on function public.communication_external_status(),public.communication_external_set_enabled(boolean),public.communication_external_history(),public.communication_external_reserve(uuid,integer,text,uuid,boolean),public.communication_external_claim(uuid,uuid),public.communication_external_record(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.communication_external_status(),public.communication_external_set_enabled(boolean),public.communication_external_history(),public.communication_external_reserve(uuid,integer,text,uuid,boolean) to authenticated;
grant execute on function public.communication_external_claim(uuid,uuid),public.communication_external_record(uuid,uuid,text) to service_role;
