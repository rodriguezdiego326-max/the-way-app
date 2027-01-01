-- Phase 3A: planning only. No recipient list export, send permission, queue,
-- scheduler, provider call, or delivery endpoint. A prepared plan is NOT approval to send.
create table private.communication_campaign_previews (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 id uuid not null unique default gen_random_uuid(),
 session_id uuid not null,
 draft_id uuid not null references private.communication_drafts(id),
 revision integer not null check(revision>0),
 eligibility jsonb not null,
 expires_at timestamptz not null
);
create table private.communication_campaign_plans (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 draft_id uuid not null references private.communication_drafts(id),
 revision integer not null check(revision>0),
 channel text not null check(channel in ('in_app','email','push')),
 audience text not null check(audience in ('all','en','es')),
 content jsonb not null,
 eligible_en bigint not null check(eligible_en>=0),
 eligible_es bigint not null check(eligible_es>=0),
 eligibility_fingerprint text not null,
 created_at timestamptz not null default clock_timestamp(),
 cancelled_at timestamptz,
 unique(draft_id,revision)
);
alter table private.communication_campaign_previews enable row level security;
alter table private.communication_campaign_plans enable row level security;
revoke all on private.communication_campaign_previews,private.communication_campaign_plans from public,anon,authenticated,service_role;

-- One count per eligible account, not per destination. Digest is internal,
-- detects audience membership/language changes; it is never a delivery grant.
create function private.communication_campaign_eligibility(p_channel text,p_audience text)
returns jsonb language sql stable security definer set search_path='' as $$
 with eligible as (
 select p.id,p.app_language as lang
 from public.profiles p join auth.users u on u.id=p.id
 join private.communication_preferences c on c.profile_id=p.id and c.channel=p_channel and c.opted_in
 where p.onboarding_completed is true and p.app_language in ('en','es')
 and (p_audience='all' or p.app_language=p_audience)
 and u.deleted_at is null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=now())
 and (p_channel='in_app' or
 (p_channel='email' and u.email_confirmed_at is not null and u.email ~ '^[^[:space:][:cntrl:],;<>@]+@[^[:space:][:cntrl:],;<>@]+[.][^[:space:][:cntrl:],;<>@]+$') or
 (p_channel='push' and exists(select 1 from public.push_preferences x where x.profile_id=p.id and x.push_enabled)
 and exists(select 1 from public.push_devices d where d.profile_id=p.id and d.platform='ios' and d.environment='production' and d.enabled and d.invalidated_at is null and nullif(btrim(d.token),'') is not null)))
 )
 select jsonb_build_object('en',count(*) filter(where lang='en'),'es',count(*) filter(where lang='es'),'total',count(*),
 'fingerprint',encode(sha256(convert_to(coalesce(string_agg(id::text||':'||lang,',' order by id),''),'UTF8')),'hex')) from eligible
$$;
revoke all on function private.communication_campaign_eligibility(text,text) from public,anon,authenticated,service_role;

create function public.communication_campaign_preview(p_draft_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; d private.communication_drafts%rowtype; e jsonb; v private.communication_campaign_previews%rowtype;
begin
 sid:=private.communication_live_owner_session();
 select * into d from private.communication_drafts where id=p_draft_id and revision=p_revision and not archived for share;
 if not found then raise exception 'draft_conflict_refresh_required' using errcode='40001';end if;
 e:=private.communication_campaign_eligibility(d.channel,d.audience);
 insert into private.communication_campaign_previews(owner_id,session_id,draft_id,revision,eligibility,expires_at)
 values(auth.uid(),sid,d.id,d.revision,e,clock_timestamp()+interval '5 minutes')
 on conflict(owner_id) do update set id=gen_random_uuid(),session_id=excluded.session_id,draft_id=excluded.draft_id,revision=excluded.revision,eligibility=excluded.eligibility,expires_at=excluded.expires_at
 returning * into v;
 return (e-'fingerprint')||jsonb_build_object('preview_id',v.id,'draft_id',d.id,'revision',d.revision,'channel',d.channel,'audience',d.audience,'expires_at',v.expires_at,'delivery_enabled',false);
end;
$$;

create function public.communication_campaign_prepare(p_draft_id uuid,p_revision integer,p_preview_id uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; d private.communication_drafts%rowtype; v private.communication_campaign_previews%rowtype; e jsonb; c private.communication_campaign_plans%rowtype;
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 select * into d from private.communication_drafts where id=p_draft_id and revision=p_revision and not archived for share;
 if not found then raise exception 'draft_conflict_refresh_required' using errcode='40001';end if;
 select * into v from private.communication_campaign_previews where owner_id=auth.uid() and id=p_preview_id and session_id=sid and draft_id=d.id and revision=d.revision for update;
 if not found or v.expires_at<=clock_timestamp() then raise exception 'fresh_preview_required' using errcode='22023';end if;
 e:=private.communication_campaign_eligibility(d.channel,d.audience);
 if e is distinct from v.eligibility then raise exception 'audience_changed_refresh_required' using errcode='40001';end if;
 if (e->>'total')::bigint=0 then raise exception 'no_eligible_recipients' using errcode='22023';end if;
 insert into private.communication_campaign_plans(owner_id,draft_id,revision,channel,audience,content,eligible_en,eligible_es,eligibility_fingerprint)
 values(auth.uid(),d.id,d.revision,d.channel,d.audience,jsonb_build_object('title_en',d.title_en,'body_en',d.body_en,'title_es',d.title_es,'body_es',d.body_es),(e->>'en')::bigint,(e->>'es')::bigint,e->>'fingerprint')
 on conflict(draft_id,revision) do nothing returning * into c;
 if c.id is null then raise exception 'revision_already_prepared' using errcode='23505';end if;
 delete from private.communication_campaign_previews where owner_id=auth.uid() and id=v.id;
 return jsonb_build_object('id',c.id,'status','prepared','delivery_enabled',false,'total',c.eligible_en+c.eligible_es);
end;
$$;
create function public.communication_campaign_history()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'draft_id',c.draft_id,'revision',c.revision,'channel',c.channel,'audience',c.audience,'title_en',c.content->>'title_en','title_es',c.content->>'title_es','en',c.eligible_en,'es',c.eligible_es,'total',c.eligible_en+c.eligible_es,'created_at',c.created_at,'cancelled_at',c.cancelled_at,'status',case when c.cancelled_at is not null then 'cancelled' when d.archived or d.revision<>c.revision then 'superseded' else 'prepared' end,'delivery_enabled',false) order by c.created_at desc,c.id)
 from (select * from private.communication_campaign_plans where owner_id=auth.uid() order by created_at desc,id limit 50)c join private.communication_drafts d on d.id=c.draft_id),'[]'::jsonb);
end;
$$;
create function public.communication_campaign_cancel(p_plan_id uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.communication_campaign_plans%rowtype;
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 update private.communication_campaign_plans set cancelled_at=coalesce(cancelled_at,clock_timestamp()) where id=p_plan_id and owner_id=auth.uid() returning * into c;
 if not found then raise exception 'plan_unavailable' using errcode='42501';end if;
 return jsonb_build_object('id',c.id,'status','cancelled','delivery_enabled',false);
end;
$$;
revoke all on function public.communication_campaign_preview(uuid,integer),public.communication_campaign_prepare(uuid,integer,uuid,boolean),public.communication_campaign_history(),public.communication_campaign_cancel(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.communication_campaign_preview(uuid,integer),public.communication_campaign_prepare(uuid,integer,uuid,boolean),public.communication_campaign_history(),public.communication_campaign_cancel(uuid,boolean) to authenticated;
