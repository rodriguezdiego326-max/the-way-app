-- Phase 3D.1: push audience review and no-send rehearsal only.
-- A rehearsal is NOT authorization to dispatch. No queue, provider call,
-- delivery control, scheduler, or recipient/token export is introduced.
create table private.communication_push_reviews (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 id uuid not null unique default gen_random_uuid(),
 session_id uuid not null,
 plan_id uuid not null references private.communication_campaign_plans(id) on delete cascade,
 snapshot_hash text not null check(length(snapshot_hash)=64),
 en_accounts integer not null check(en_accounts>=0),
 es_accounts integer not null check(es_accounts>=0),
 en_devices integer not null check(en_devices>=en_accounts),
 es_devices integer not null check(es_devices>=es_accounts),
 expires_at timestamptz not null,
 check(en_accounts+es_accounts between 1 and 25),
 check(en_devices+es_devices between 1 and 25)
);
create table private.communication_push_rehearsals (
 id uuid primary key default gen_random_uuid(),
 review_id uuid not null unique,
 owner_id uuid not null references auth.users(id) on delete cascade,
 plan_id uuid not null references private.communication_campaign_plans(id) on delete cascade,
 en_accounts integer not null check(en_accounts>=0),
 es_accounts integer not null check(es_accounts>=0),
 en_devices integer not null check(en_devices>=en_accounts),
 es_devices integer not null check(es_devices>=es_accounts),
 checked_at timestamptz not null default clock_timestamp(),
 check(en_accounts+es_accounts between 1 and 25),
 check(en_devices+es_devices between 1 and 25)
);
create index communication_push_rehearsal_owner_idx on private.communication_push_rehearsals(owner_id,checked_at desc);
alter table private.communication_push_reviews enable row level security;
alter table private.communication_push_rehearsals enable row level security;
revoke all on private.communication_push_reviews,private.communication_push_rehearsals from public,anon,authenticated,service_role;

-- Snapshot includes account identity, app language, both consent timestamps,
-- installation identity and the device token digest. None are exposed to clients.
-- A nonempty token is counted the same way as the existing campaign planner;
-- malformed or duplicate registrations fail closed rather than being dropped.
create function private.communication_push_snapshot(p_audience text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if p_audience is null or p_audience not in ('all','en','es') then raise exception 'invalid_audience' using errcode='22023';end if;
 with destinations as materialized (
  select p.id as account_id,p.app_language as lang,c.updated_at as consent_at,x.updated_at as push_at,
  d.id as device_id,d.installation_id,d.updated_at as device_at,
  encode(sha256(convert_to(d.token,'UTF8')),'hex') as token_hash,
  (length(d.token) between 64 and 256 and length(d.token)%2=0 and d.token ~ '^[0-9a-fA-F]+$') as valid_token,
  exists(select 1 from public.push_devices other where other.id<>d.id and other.platform='ios' and other.environment='production'
   and other.enabled and other.invalidated_at is null and lower(other.token)=lower(d.token)) as duplicate_token
  from public.profiles p
  join auth.users a on a.id=p.id
  join private.communication_preferences c on c.profile_id=p.id and c.channel='push' and c.opted_in
  join public.push_preferences x on x.profile_id=p.id and x.push_enabled
  join public.push_devices d on d.profile_id=p.id and d.platform='ios' and d.environment='production' and d.enabled and d.invalidated_at is null and nullif(btrim(d.token),'') is not null
  where p.onboarding_completed is true and p.app_language in ('en','es') and (p_audience='all' or p.app_language=p_audience)
   and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now())
  order by p.id,d.id for share of p,a,c,x,d
 ), members as (
  select distinct account_id,lang from destinations
 ), member_counts as (
  select count(*) filter(where lang='en') en_accounts,count(*) filter(where lang='es') es_accounts,
   encode(sha256(convert_to(coalesce(string_agg(account_id::text||':'||lang,',' order by account_id),''),'UTF8')),'hex') member_hash
  from members
 ), device_counts as (
  select count(*) filter(where lang='en') en_devices,count(*) filter(where lang='es') es_devices,
   count(*) filter(where not valid_token) invalid_devices,count(*) filter(where duplicate_token) duplicate_devices,
   encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(destinations) order by account_id,device_id),'[]'::jsonb)::text,'UTF8')),'hex') snapshot_hash
  from destinations
 )
 select to_jsonb(member_counts)||to_jsonb(device_counts) into result from member_counts cross join device_counts;
 return result;
end;
$$;
revoke all on function private.communication_push_snapshot(text) from public,anon,authenticated,service_role;

create function public.communication_push_review_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 return jsonb_build_object('delivery_enabled',false,'max_accounts',25,'max_devices',25,
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'plan_id',r.plan_id,'draft_id',p.draft_id,'revision',p.revision,
 'en_accounts',r.en_accounts,'es_accounts',r.es_accounts,'en_devices',r.en_devices,'es_devices',r.es_devices,
 'checked_at',r.checked_at,'status','rehearsed','sent',0) order by r.checked_at desc,r.id)
 from (select * from private.communication_push_rehearsals where owner_id=auth.uid() order by checked_at desc,id limit 30)r
 join private.communication_campaign_plans p on p.id=r.plan_id),'[]'::jsonb));
end;
$$;

create function public.communication_push_review(p_draft_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; u uuid:=auth.uid(); c private.communication_campaign_plans%rowtype; e jsonb; v private.communication_push_reviews%rowtype;
begin
 sid:=private.communication_live_owner_session();
 perform pg_advisory_xact_lock(hashtextextended('communication_push_review:'||u::text,0));
 select cp.* into c from private.communication_campaign_plans cp join private.communication_drafts d on d.id=cp.draft_id
 where cp.owner_id=u and cp.draft_id=p_draft_id and cp.revision=p_revision and cp.channel='push' and cp.cancelled_at is null
 and d.revision=cp.revision and d.channel='push' and not d.archived for share of cp,d;
 if not found then raise exception 'current_push_plan_required' using errcode='22023';end if;
 e:=private.communication_push_snapshot(c.audience);
 if (e->>'member_hash') is distinct from c.eligibility_fingerprint or (e->>'en_accounts')::bigint<>c.eligible_en or (e->>'es_accounts')::bigint<>c.eligible_es then
  raise exception 'push_audience_changed_new_plan_required' using errcode='40001';end if;
 if (e->>'en_accounts')::bigint+(e->>'es_accounts')::bigint not between 1 and 25 or (e->>'en_devices')::bigint+(e->>'es_devices')::bigint not between 1 and 25 then
  raise exception 'push_audience_outside_initial_limit' using errcode='22023';end if;
 if (e->>'invalid_devices')::bigint<>0 or (e->>'duplicate_devices')::bigint<>0 then
  raise exception 'push_registrations_need_review' using errcode='22023';end if;
 insert into private.communication_push_reviews(owner_id,session_id,plan_id,snapshot_hash,en_accounts,es_accounts,en_devices,es_devices,expires_at)
 values(u,sid,c.id,e->>'snapshot_hash',(e->>'en_accounts')::int,(e->>'es_accounts')::int,(e->>'en_devices')::int,(e->>'es_devices')::int,clock_timestamp()+interval '5 minutes')
 on conflict(owner_id) do update set id=gen_random_uuid(),session_id=excluded.session_id,plan_id=excluded.plan_id,snapshot_hash=excluded.snapshot_hash,
 en_accounts=excluded.en_accounts,es_accounts=excluded.es_accounts,en_devices=excluded.en_devices,es_devices=excluded.es_devices,expires_at=excluded.expires_at returning * into v;
 return jsonb_build_object('review_id',v.id,'plan_id',c.id,'draft_id',c.draft_id,'revision',c.revision,'audience',c.audience,
 'en_accounts',v.en_accounts,'es_accounts',v.es_accounts,'en_devices',v.en_devices,'es_devices',v.es_devices,
 'expires_at',v.expires_at,'max_accounts',25,'max_devices',25,'delivery_enabled',false,
 'message_en','Open SOLAPATH for the latest updates.','message_es','Abre SOLAPATH para ver las últimas novedades.');
end;
$$;

-- Confirmation recomputes the snapshot; changed membership, consent, device
-- registration, language, cancelled/superseded plan or expiry prevents rehearsal.
-- No record here can be consumed by a provider or send worker.
create function public.communication_push_rehearse(p_review_id uuid,p_expected_accounts integer,p_expected_devices integer,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; u uuid:=auth.uid(); v private.communication_push_reviews%rowtype; c private.communication_campaign_plans%rowtype; e jsonb; r private.communication_push_rehearsals%rowtype;
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true or p_expected_accounts is null or p_expected_devices is null or p_expected_accounts not between 1 and 25 or p_expected_devices not between 1 and 25 then raise exception 'explicit_rehearsal_confirmation_required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('communication_push_review:'||u::text,0));
 select * into v from private.communication_push_reviews where owner_id=u and id=p_review_id and session_id=sid for update;
 if not found or v.expires_at<=clock_timestamp() or v.en_accounts+v.es_accounts<>p_expected_accounts or v.en_devices+v.es_devices<>p_expected_devices then
  raise exception 'fresh_push_review_required' using errcode='22023';end if;
 select cp.* into c from private.communication_campaign_plans cp join private.communication_drafts d on d.id=cp.draft_id
 where cp.id=v.plan_id and cp.owner_id=u and cp.channel='push' and cp.cancelled_at is null and d.channel='push' and d.revision=cp.revision and not d.archived for share of cp,d;
 if not found then raise exception 'current_push_plan_required' using errcode='22023';end if;
 e:=private.communication_push_snapshot(c.audience);
 if (e->>'snapshot_hash') is distinct from v.snapshot_hash or (e->>'member_hash') is distinct from c.eligibility_fingerprint
 or (e->>'en_accounts')::bigint<>v.en_accounts or (e->>'es_accounts')::bigint<>v.es_accounts
 or (e->>'en_devices')::bigint<>v.en_devices or (e->>'es_devices')::bigint<>v.es_devices
 or (e->>'invalid_devices')::bigint<>0 or (e->>'duplicate_devices')::bigint<>0 then
  raise exception 'push_audience_or_device_changed' using errcode='40001';end if;
 if v.expires_at<=clock_timestamp() then raise exception 'fresh_push_review_required' using errcode='22023';end if;
 insert into private.communication_push_rehearsals(review_id,owner_id,plan_id,en_accounts,es_accounts,en_devices,es_devices)
 values(v.id,u,c.id,v.en_accounts,v.es_accounts,v.en_devices,v.es_devices) returning * into r;
 delete from private.communication_push_reviews where owner_id=u and id=v.id;
 return jsonb_build_object('id',r.id,'status','rehearsed','accounts',p_expected_accounts,'devices',p_expected_devices,'sent',0,'delivery_enabled',false);
end;
$$;
revoke all on function public.communication_push_review_status(),public.communication_push_review(uuid,integer),public.communication_push_rehearse(uuid,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.communication_push_review_status(),public.communication_push_review(uuid,integer),public.communication_push_rehearse(uuid,integer,integer,boolean) to authenticated;
