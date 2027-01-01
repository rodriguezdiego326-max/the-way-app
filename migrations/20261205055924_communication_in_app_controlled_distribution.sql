-- Phase 3B controlled distribution: one atomic in-app publication, at most 25
-- consenting accounts, fresh review and one-shot MFA-session-bound arming.
-- No email, APNs, scheduling, or other external delivery. Default paused.
create table private.communication_in_app_publication_previews (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 id uuid not null unique default gen_random_uuid(),
 session_id uuid not null,
 plan_id uuid not null references private.communication_campaign_plans(id) on delete cascade,
 snapshot_hash text not null,
 en_count integer not null check(en_count>=0),
 es_count integer not null check(es_count>=0),
 expires_at timestamptz not null
);
create table private.communication_in_app_publication_control (
 singleton boolean primary key default true check(singleton),
 armed_owner uuid references auth.users(id) on delete set null,
 armed_session uuid,
 armed_preview uuid,
 expires_at timestamptz
);
insert into private.communication_in_app_publication_control(singleton) values(true);
create table private.communication_in_app_publications (
 id uuid primary key default gen_random_uuid(),
 plan_id uuid not null unique references private.communication_campaign_plans(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 en_count integer not null check(en_count>=0),
 es_count integer not null check(es_count>=0),
 published_at timestamptz not null default clock_timestamp(),
 withdrawn_at timestamptz,
 check(en_count+es_count between 1 and 25)
);
create table private.communication_in_app_receipts (
 id uuid primary key default gen_random_uuid(),
 publication_id uuid not null references private.communication_in_app_publications(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 language text not null check(language in ('en','es')),
 title text not null,
 body text not null,
 published_at timestamptz not null,
 read_at timestamptz,
 consent_revoked_at timestamptz,
 unique(publication_id,recipient_id)
);
create index communication_in_app_receipts_recipient_idx on private.communication_in_app_receipts(recipient_id,published_at desc);
alter table private.communication_in_app_publication_previews enable row level security;
alter table private.communication_in_app_publication_control enable row level security;
alter table private.communication_in_app_publications enable row level security;
alter table private.communication_in_app_receipts enable row level security;
revoke all on private.communication_in_app_publication_previews,private.communication_in_app_publication_control,private.communication_in_app_publications,private.communication_in_app_receipts from public,anon,authenticated,service_role;

-- Private snapshot with row locking so opt-out, language changes and account
-- changes serialize with publication. New opt-ins after snapshot are excluded.
create function private.communication_in_app_snapshot(p_audience text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare recipients jsonb; en_n integer; es_n integer; member_hash text;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'lang',t.lang,'consent_at',t.consent_at) order by t.id),'[]'::jsonb),
 count(*) filter(where t.lang='en'),count(*) filter(where t.lang='es'),
 encode(sha256(convert_to(coalesce(string_agg(t.id::text||':'||t.lang,',' order by t.id),''),'UTF8')),'hex')
 into recipients,en_n,es_n,member_hash
 from (select p.id,p.app_language lang,x.updated_at consent_at
 from public.profiles p join auth.users a on a.id=p.id
 join private.communication_preferences x on x.profile_id=p.id and x.channel='in_app' and x.opted_in
 where p.onboarding_completed is true and p.app_language in ('en','es') and (p_audience='all' or p.app_language=p_audience)
 and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now())
 order by p.id limit 26 for share of p,a,x)t;
 return jsonb_build_object('recipients',recipients,'en',en_n,'es',es_n,'total',en_n+es_n,'member_hash',member_hash,
 'snapshot_hash',encode(sha256(convert_to(recipients::text,'UTF8')),'hex'));
end;
$$;
revoke all on function private.communication_in_app_snapshot(text) from public,anon,authenticated,service_role;

create function public.communication_in_app_publication_review(p_draft_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; c private.communication_campaign_plans%rowtype; e jsonb; v private.communication_in_app_publication_previews%rowtype;
begin
 sid:=private.communication_live_owner_session();
 select cp.* into c from private.communication_campaign_plans cp join private.communication_drafts d on d.id=cp.draft_id
 where cp.owner_id=auth.uid() and cp.draft_id=p_draft_id and cp.revision=p_revision and cp.channel='in_app' and cp.cancelled_at is null and d.revision=cp.revision and not d.archived for share of cp,d;
 if not found then raise exception 'current_in_app_plan_required' using errcode='22023';end if;
 if exists(select 1 from private.communication_in_app_pilot_receipts where plan_id=c.id) or exists(select 1 from private.communication_in_app_publications where plan_id=c.id) then raise exception 'fresh_unpublished_plan_required' using errcode='23505';end if;
 e:=private.communication_in_app_snapshot(c.audience);
 if (e->>'total')::int not between 1 and 25 then raise exception 'audience_outside_initial_limit' using errcode='22023';end if;
 if e->>'member_hash' is distinct from c.eligibility_fingerprint then raise exception 'audience_changed_new_plan_required' using errcode='40001';end if;
 insert into private.communication_in_app_publication_previews(owner_id,session_id,plan_id,snapshot_hash,en_count,es_count,expires_at)
 values(auth.uid(),sid,c.id,e->>'snapshot_hash',(e->>'en')::int,(e->>'es')::int,clock_timestamp()+interval '5 minutes')
 on conflict(owner_id) do update set id=gen_random_uuid(),session_id=excluded.session_id,plan_id=excluded.plan_id,snapshot_hash=excluded.snapshot_hash,en_count=excluded.en_count,es_count=excluded.es_count,expires_at=excluded.expires_at returning * into v;
 return jsonb_build_object('preview_id',v.id,'plan_id',c.id,'draft_id',c.draft_id,'revision',c.revision,'audience',c.audience,'content',c.content,'en',v.en_count,'es',v.es_count,'total',v.en_count+v.es_count,'expires_at',v.expires_at,'max_recipients',25);
end;
$$;
create function public.communication_in_app_publication_arm(p_preview_id uuid,p_confirm boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare sid uuid; v private.communication_in_app_publication_previews%rowtype;
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 perform 1 from private.communication_in_app_publication_control where singleton for update;
 if not found then raise exception 'publication_control_unavailable';end if;
 select * into v from private.communication_in_app_publication_previews where id=p_preview_id and owner_id=auth.uid() and session_id=sid for share;
 if not found or v.expires_at<=clock_timestamp() then raise exception 'fresh_review_required' using errcode='22023';end if;
 update private.communication_in_app_publication_control set armed_owner=auth.uid(),armed_session=sid,armed_preview=v.id,expires_at=v.expires_at where singleton;
 return true;
end;
$$;
create function public.communication_in_app_publication_pause()
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 update private.communication_in_app_publication_control set armed_owner=null,armed_session=null,armed_preview=null,expires_at=null where singleton;
 if not found then raise exception 'publication_control_unavailable';end if;
 return true;
end;
$$;

create function public.communication_in_app_publication_publish(p_preview_id uuid,p_expected_en integer,p_expected_es integer,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; ctl private.communication_in_app_publication_control%rowtype; v private.communication_in_app_publication_previews%rowtype; c private.communication_campaign_plans%rowtype; d private.communication_drafts%rowtype; e jsonb; pub private.communication_in_app_publications%rowtype; inserted integer;
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true or p_expected_en is null or p_expected_es is null or p_expected_en<0 or p_expected_es<0 or p_expected_en::bigint+p_expected_es::bigint not between 1 and 25 then raise exception 'explicit_publication_confirmation_required' using errcode='22023';end if;
 select * into ctl from private.communication_in_app_publication_control where singleton for update;
 if not found or ctl.armed_owner is distinct from auth.uid() or ctl.armed_session is distinct from sid or ctl.armed_preview is distinct from p_preview_id or ctl.expires_at is null or ctl.expires_at<=clock_timestamp() then raise exception 'publication_paused_or_expired' using errcode='42501';end if;
 select * into v from private.communication_in_app_publication_previews where id=p_preview_id and owner_id=auth.uid() and session_id=sid for update;
 if not found or v.expires_at<=clock_timestamp() or v.en_count<>p_expected_en or v.es_count<>p_expected_es then raise exception 'fresh_review_required' using errcode='22023';end if;
 select * into c from private.communication_campaign_plans where id=v.plan_id and owner_id=auth.uid() and channel='in_app' and cancelled_at is null for update;
 if not found then raise exception 'current_in_app_plan_required' using errcode='42501';end if;
 select * into d from private.communication_drafts where id=c.draft_id and revision=c.revision and not archived and channel='in_app' for share;
 if not found then raise exception 'draft_conflict_refresh_required' using errcode='40001';end if;
 if exists(select 1 from private.communication_in_app_pilot_receipts where plan_id=c.id) or exists(select 1 from private.communication_in_app_publications where plan_id=c.id) then raise exception 'fresh_unpublished_plan_required' using errcode='23505';end if;
 e:=private.communication_in_app_snapshot(c.audience);
 if e->>'snapshot_hash' is distinct from v.snapshot_hash or e->>'member_hash' is distinct from c.eligibility_fingerprint or (e->>'en')::int<>v.en_count or (e->>'es')::int<>v.es_count then raise exception 'audience_changed_new_review_required' using errcode='40001';end if;
 if clock_timestamp()>=v.expires_at then raise exception 'fresh_review_required' using errcode='22023';end if;
 insert into private.communication_in_app_publications(plan_id,owner_id,en_count,es_count) values(c.id,auth.uid(),v.en_count,v.es_count) returning * into pub;
 insert into private.communication_in_app_receipts(publication_id,recipient_id,language,title,body,published_at)
 select pub.id,(j->>'id')::uuid,j->>'lang',case when j->>'lang'='es' then c.content->>'title_es' else c.content->>'title_en' end,
 case when j->>'lang'='es' then c.content->>'body_es' else c.content->>'body_en' end,pub.published_at from jsonb_array_elements(e->'recipients') j;
 get diagnostics inserted=row_count;
 if inserted<>v.en_count+v.es_count then raise exception 'publication_count_mismatch';end if;
 update private.communication_in_app_publication_control set armed_owner=null,armed_session=null,armed_preview=null,expires_at=null where singleton;
 delete from private.communication_in_app_publication_previews where owner_id=auth.uid() and id=v.id;
 return jsonb_build_object('id',pub.id,'status','published','recipient_count',inserted,'auto_paused',true);
end;
$$;
create function public.communication_in_app_publication_withdraw(p_publication_id uuid,p_confirm boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 update private.communication_in_app_publications set withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where id=p_publication_id and owner_id=auth.uid();
 if not found then raise exception 'publication_unavailable' using errcode='42501';end if;
 return true;
end;
$$;
create function public.communication_in_app_publication_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare sid uuid; ctl private.communication_in_app_publication_control%rowtype;
begin
 sid:=private.communication_live_owner_session();
 select * into ctl from private.communication_in_app_publication_control where singleton;
 return jsonb_build_object('armed',coalesce(ctl.armed_owner=auth.uid() and ctl.armed_session=sid and ctl.expires_at>now(),false),'armed_preview',case when ctl.armed_owner=auth.uid() and ctl.armed_session=sid and ctl.expires_at>now() then ctl.armed_preview else null end,
 'max_recipients',25,'history',coalesce((select jsonb_agg(jsonb_build_object('id',z.id,'plan_id',z.plan_id,'title_en',c.content->>'title_en','title_es',c.content->>'title_es','audience',c.audience,'en',z.en_count,'es',z.es_count,'total',z.en_count+z.es_count,'published_at',z.published_at,
 'status',case when z.withdrawn_at is not null or c.cancelled_at is not null then 'withdrawn' else 'published' end,
 'read',s.read_count,'unread',s.unread_count,'revoked',s.revoked_count,'retained',s.retained_count) order by z.published_at desc,z.id)
 from (select * from private.communication_in_app_publications where owner_id=auth.uid() order by published_at desc,id limit 50)z join private.communication_campaign_plans c on c.id=z.plan_id
 cross join lateral (select count(*) filter(where r.read_at is not null) read_count,count(*) filter(where r.read_at is null and r.consent_revoked_at is null and z.withdrawn_at is null and c.cancelled_at is null) unread_count,count(*) filter(where r.consent_revoked_at is not null) revoked_count,count(*) retained_count from private.communication_in_app_receipts r where r.publication_id=z.id)s),'[]'::jsonb));
end;
$$;

create function private.communication_publication_revoke_consent()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.channel='in_app' and old.opted_in and (tg_op='DELETE' or new.opted_in is distinct from true) then
  update private.communication_in_app_receipts set consent_revoked_at=coalesce(consent_revoked_at,clock_timestamp()) where recipient_id=old.profile_id;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end;
$$;
revoke all on function private.communication_publication_revoke_consent() from public,anon,authenticated,service_role;
create trigger communication_publication_revoke_consent after update of opted_in or delete on private.communication_preferences for each row execute function private.communication_publication_revoke_consent();

create or replace function public.communication_in_app_pilot_status(p_draft_id uuid,p_revision integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); c private.communication_campaign_plans%rowtype; lang text; candidate jsonb:=null; eligible boolean:=false; e jsonb;
begin
 perform private.communication_live_owner_session();
 select p.app_language into lang from public.profiles p join auth.users a on a.id=p.id
 join private.communication_preferences x on x.profile_id=p.id and x.channel='in_app' and x.opted_in
 where p.id=u and p.onboarding_completed and p.app_language in ('en','es') and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now());
 select c0.* into c from private.communication_campaign_plans c0 join private.communication_drafts d on d.id=c0.draft_id
 where c0.owner_id=u and c0.draft_id=p_draft_id and c0.revision=p_revision and c0.channel='in_app' and c0.cancelled_at is null and not d.archived and d.revision=c0.revision;
 if found then
  e:=private.communication_campaign_eligibility('in_app',c.audience);
  eligible:=coalesce(lang is not null and (c.audience='all' or c.audience=lang) and e->>'fingerprint'=c.eligibility_fingerprint and not exists(select 1 from private.communication_in_app_pilot_receipts r where r.plan_id=c.id) and not exists(select 1 from private.communication_in_app_publications z where z.plan_id=c.id),false);
  candidate:=jsonb_build_object('plan_id',c.id,'revision',c.revision,'eligible',eligible,'recipient_count',case when eligible then 1 else 0 end,'language',lang,
   'title',case when lang='es' then c.content->>'title_es' else c.content->>'title_en' end,
   'body',case when lang='es' then c.content->>'body_es' else c.content->>'body_en' end);
 end if;
 return jsonb_build_object('enabled',coalesce((select enabled from private.communication_in_app_pilot_control where singleton),false),'bulk_enabled',false,'candidate',candidate,
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'plan_id',r.plan_id,'title',r.title,'language',r.language,'published_at',r.published_at,'read_at',r.read_at,'status',
 case when r.withdrawn_at is not null or cp.cancelled_at is not null then 'withdrawn' when r.consent_revoked_at is not null then 'consent_revoked' when r.read_at is not null then 'read' else 'unread' end) order by r.published_at desc,r.id)
 from (select * from private.communication_in_app_pilot_receipts where owner_id=u order by published_at desc,id limit 50)r join private.communication_campaign_plans cp on cp.id=r.plan_id),'[]'::jsonb));
end;
$$;
create or replace function public.communication_in_app_pilot_publish(p_plan_id uuid,p_language text,p_expected_count integer,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c private.communication_campaign_plans%rowtype; d private.communication_drafts%rowtype; lang text; allowed boolean; e jsonb; r private.communication_in_app_pilot_receipts%rowtype;
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true or p_expected_count is distinct from 1 or p_language is null or p_language not in ('en','es') then raise exception 'explicit_owner_confirmation_required' using errcode='22023';end if;
 select enabled into allowed from private.communication_in_app_pilot_control where singleton for update;
 if allowed is distinct from true then raise exception 'pilot_paused' using errcode='42501';end if;
 select * into c from private.communication_campaign_plans where id=p_plan_id and owner_id=u and channel='in_app' and cancelled_at is null for update;
 if not found then raise exception 'plan_unavailable' using errcode='42501';end if;
 if exists(select 1 from private.communication_in_app_publications where plan_id=c.id) then raise exception 'plan_already_published_to_users' using errcode='23505';end if;
 select * into d from private.communication_drafts where id=c.draft_id and revision=c.revision and not archived and channel='in_app' for share;
 if not found then raise exception 'draft_conflict_refresh_required' using errcode='40001';end if;
 select p.app_language into lang from public.profiles p join auth.users a on a.id=p.id join private.communication_preferences x on x.profile_id=p.id and x.channel='in_app' and x.opted_in
 where p.id=u and p.onboarding_completed and p.app_language in ('en','es') and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now()) for share of p,x;
 if lang is distinct from p_language or (c.audience<>'all' and c.audience<>lang) then raise exception 'owner_consent_or_language_changed' using errcode='42501';end if;
 e:=private.communication_campaign_eligibility('in_app',c.audience);
 if e->>'fingerprint' is distinct from c.eligibility_fingerprint then raise exception 'audience_changed_new_plan_required' using errcode='40001';end if;
 insert into private.communication_in_app_pilot_receipts(plan_id,owner_id,recipient_id,language,title,body)
 values(c.id,u,u,lang,case when lang='es' then c.content->>'title_es' else c.content->>'title_en' end,case when lang='es' then c.content->>'body_es' else c.content->>'body_en' end)
 on conflict(plan_id) do nothing returning * into r;
 if r.id is null then raise exception 'plan_already_published' using errcode='23505';end if;
 return jsonb_build_object('id',r.id,'status','published','recipient_count',1,'scope','owner_only','bulk_enabled',false);
end;
$$;

-- Keep the old inbox RPC signature compatible with earlier installed builds.
create or replace function public.communication_announcements_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid; consent boolean;
begin
 u:=private.communication_inbox_user();
 consent:=exists(select 1 from private.communication_preferences where profile_id=u and channel='in_app' and opted_in);
 return jsonb_build_object('opted_in',consent,'items',case when not consent then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(t) order by t.published_at desc,t.id) from (
 select * from (
 select r.id,r.language,r.title,r.body,r.published_at,r.read_at,true is_test from private.communication_in_app_pilot_receipts r join private.communication_campaign_plans c on c.id=r.plan_id where r.recipient_id=u and r.withdrawn_at is null and r.consent_revoked_at is null and c.cancelled_at is null
 union all
 select r.id,r.language,r.title,r.body,r.published_at,r.read_at,false is_test from private.communication_in_app_receipts r join private.communication_in_app_publications z on z.id=r.publication_id join private.communication_campaign_plans c on c.id=z.plan_id where r.recipient_id=u and r.consent_revoked_at is null and z.withdrawn_at is null and c.cancelled_at is null
 )q order by published_at desc,id limit 100)t),'[]'::jsonb) end);
end;
$$;
create or replace function public.communication_announcements_mark_read(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid;
begin
 u:=private.communication_inbox_user();
 perform 1 from private.communication_preferences where profile_id=u and channel='in_app' and opted_in for share;
 if not found then raise exception 'consent_required' using errcode='42501';end if;
 update private.communication_in_app_pilot_receipts r set read_at=coalesce(r.read_at,clock_timestamp())
 where r.id=p_id and r.recipient_id=u and r.withdrawn_at is null and r.consent_revoked_at is null and exists(select 1 from private.communication_campaign_plans c where c.id=r.plan_id and c.cancelled_at is null);
 if found then return true;end if;
 update private.communication_in_app_receipts r set read_at=coalesce(r.read_at,clock_timestamp())
 where r.id=p_id and r.recipient_id=u and r.consent_revoked_at is null and exists(select 1 from private.communication_in_app_publications z join private.communication_campaign_plans c on c.id=z.plan_id where z.id=r.publication_id and z.withdrawn_at is null and c.cancelled_at is null);
 if not found then raise exception 'announcement_unavailable' using errcode='42501';end if;
 return true;
end;
$$;
revoke all on function public.communication_in_app_publication_review(uuid,integer),public.communication_in_app_publication_arm(uuid,boolean),public.communication_in_app_publication_pause(),public.communication_in_app_publication_publish(uuid,integer,integer,boolean),public.communication_in_app_publication_withdraw(uuid,boolean),public.communication_in_app_publication_status() from public,anon,authenticated,service_role;
grant execute on function public.communication_in_app_publication_review(uuid,integer),public.communication_in_app_publication_arm(uuid,boolean),public.communication_in_app_publication_pause(),public.communication_in_app_publication_publish(uuid,integer,integer,boolean),public.communication_in_app_publication_withdraw(uuid,boolean),public.communication_in_app_publication_status() to authenticated;
