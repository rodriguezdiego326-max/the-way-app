-- Phase 2A: explicit account consent, aggregate eligibility and owner-only
-- in-app test inbox. No SMTP/APNs worker, network request, or bulk endpoint.
create table private.communication_preferences (
 profile_id uuid not null references auth.users(id) on delete cascade,
 channel text not null check(channel in ('in_app','email','push')),
 opted_in boolean not null default false,
 updated_at timestamptz not null default now(),
 primary key(profile_id,channel)
);
create table private.communication_test_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 updated_at timestamptz not null default now()
);
insert into private.communication_test_control(singleton,enabled) values(true,false);
create table private.communication_test_inbox (
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references auth.users(id) on delete cascade,
 draft_id uuid not null references private.communication_drafts(id),
 draft_revision integer not null check(draft_revision>0),
 language text not null check(language in ('en','es')),
 title text not null,
 body text not null,
 created_at timestamptz not null default now(),
 unique(recipient_id,draft_id,draft_revision,language)
);
alter table private.communication_preferences enable row level security;
alter table private.communication_test_control enable row level security;
alter table private.communication_test_inbox enable row level security;
revoke all on private.communication_preferences,private.communication_test_control,private.communication_test_inbox from public,anon,authenticated,service_role;

create function public.communication_preferences_get()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from public.profiles where id=u) then raise exception 'not_authenticated' using errcode='42501'; end if;
 return jsonb_build_object(
 'in_app',coalesce((select opted_in from private.communication_preferences where profile_id=u and channel='in_app'),false),
 'email',coalesce((select opted_in from private.communication_preferences where profile_id=u and channel='email'),false),
 'push',coalesce((select opted_in from private.communication_preferences where profile_id=u and channel='push'),false));
end;
$$;
create function public.communication_preferences_set(p_channel text,p_opted_in boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null or not exists(select 1 from public.profiles where id=u) then raise exception 'not_authenticated' using errcode='42501'; end if;
 if p_channel is null or p_channel not in ('in_app','email','push') or p_opted_in is null then raise exception 'invalid_preference' using errcode='22023'; end if;
 insert into private.communication_preferences(profile_id,channel,opted_in)
 values(u,p_channel,p_opted_in) on conflict(profile_id,channel) do update set opted_in=excluded.opted_in,updated_at=now();
 return public.communication_preferences_get();
end;
$$;

create function public.communication_eligibility_preview(p_audience text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.require_app_owner();
 if p_audience is null or p_audience not in ('all','en','es') then raise exception 'invalid_audience' using errcode='22023'; end if;
 select jsonb_build_object('audience',p_audience,'completed_profiles',count(*),
  'in_app',count(*) filter(where exists(select 1 from private.communication_preferences c where c.profile_id=p.id and c.channel='in_app' and c.opted_in)),
  'email',count(*) filter(where u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null and exists(select 1 from private.communication_preferences c where c.profile_id=p.id and c.channel='email' and c.opted_in)),
  'push',count(*) filter(where exists(select 1 from private.communication_preferences c where c.profile_id=p.id and c.channel='push' and c.opted_in)
    and exists(select 1 from public.push_preferences x where x.profile_id=p.id and x.push_enabled)
    and exists(select 1 from public.push_devices d where d.profile_id=p.id and d.platform='ios' and d.enabled and d.invalidated_at is null)),
  'delivery_enabled',false)
 into result from public.profiles p join auth.users u on u.id=p.id
 where p.onboarding_completed is true and (p_audience='all' or p.app_language=p_audience);
 return result;
end;
$$;

create function public.communication_test_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_app_owner();
 return jsonb_build_object('in_app_test_enabled',coalesce((select enabled from private.communication_test_control where singleton),false),'external_delivery_enabled',false,'bulk_enabled',false);
end;
$$;
create function public.communication_test_set_enabled(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.require_app_owner();
 if p_enabled is null then raise exception 'invalid_value' using errcode='22023'; end if;
 update private.communication_test_control set enabled=p_enabled,updated_at=now() where singleton;
 if not found then raise exception 'test_control_unavailable'; end if;
 return public.communication_test_status();
end;
$$;
create function public.communication_test_create(p_draft_id uuid,p_revision integer,p_language text,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d private.communication_drafts%rowtype; t private.communication_test_inbox%rowtype; allowed boolean; duplicate boolean:=false;
begin
 perform private.require_app_owner();
 if p_confirm is distinct from true or p_draft_id is null or p_revision is null or p_language is null or p_language not in ('en','es') then raise exception 'invalid_test_request' using errcode='22023'; end if;
 select enabled into allowed from private.communication_test_control where singleton for update;
 if allowed is distinct from true then raise exception 'test_delivery_paused' using errcode='42501';end if;
 select * into d from private.communication_drafts where id=p_draft_id and revision=p_revision and not archived and channel='in_app' for share;
 if not found then raise exception 'draft_conflict_or_wrong_channel' using errcode='22023';end if;
 insert into private.communication_test_inbox(recipient_id,draft_id,draft_revision,language,title,body)
 values(auth.uid(),d.id,d.revision,p_language,case when p_language='es' then d.title_es else d.title_en end,case when p_language='es' then d.body_es else d.body_en end)
 on conflict(recipient_id,draft_id,draft_revision,language) do nothing returning * into t;
 if t.id is null then
  duplicate:=true;
  select * into strict t from private.communication_test_inbox where recipient_id=auth.uid() and draft_id=d.id and draft_revision=d.revision and language=p_language;
 end if;
 return jsonb_build_object('id',t.id,'status',case when duplicate then 'already_created' else 'created' end,'scope','owner_only','external_sent',0);
end;
$$;
create function public.communication_test_history()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_app_owner();
 return coalesce((select jsonb_agg(to_jsonb(t)-'recipient_id' order by t.created_at desc,t.id) from
 (select * from private.communication_test_inbox where recipient_id=auth.uid() order by created_at desc,id limit 30)t),'[]'::jsonb);
end;
$$;
revoke all on function public.communication_preferences_get(),public.communication_preferences_set(text,boolean),public.communication_eligibility_preview(text),public.communication_test_status(),public.communication_test_set_enabled(boolean),public.communication_test_create(uuid,integer,text,boolean),public.communication_test_history() from public,anon,authenticated,service_role;
grant execute on function public.communication_preferences_get(),public.communication_preferences_set(text,boolean),public.communication_eligibility_preview(text),public.communication_test_status(),public.communication_test_set_enabled(boolean),public.communication_test_create(uuid,integer,text,boolean),public.communication_test_history() to authenticated;
