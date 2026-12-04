-- Phase 3B pilot: real account inbox, strictly owner-only publication.
-- No bulk publication, email, push, scheduler, or external network calls.
create table private.communication_in_app_pilot_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
insert into private.communication_in_app_pilot_control(singleton,enabled) values(true,false);
create table private.communication_in_app_pilot_receipts (
 id uuid primary key default gen_random_uuid(),
 plan_id uuid not null unique references private.communication_campaign_plans(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 recipient_id uuid not null references auth.users(id) on delete cascade,
 language text not null check(language in ('en','es')),
 title text not null,
 body text not null,
 published_at timestamptz not null default clock_timestamp(),
 read_at timestamptz,
 withdrawn_at timestamptz,
 consent_revoked_at timestamptz,
 constraint pilot_owner_only check(owner_id=recipient_id)
);
alter table private.communication_in_app_pilot_control enable row level security;
alter table private.communication_in_app_pilot_receipts enable row level security;
revoke all on private.communication_in_app_pilot_control,private.communication_in_app_pilot_receipts from public,anon,authenticated,service_role;

-- The user inbox uses a live authenticated session, not an administrative role.
create function private.communication_inbox_user()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); raw text:=auth.jwt()->>'session_id';
begin
 if u is null or raw is null or raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'live_session_required' using errcode='42501';end if;
 if not exists(select 1 from auth.sessions s join auth.users a on a.id=s.user_id join public.profiles p on p.id=a.id
 where s.id=raw::uuid and s.user_id=u and (s.not_after is null or s.not_after>now()) and a.deleted_at is null and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=now()) and p.onboarding_completed is true)
 then raise exception 'live_session_required' using errcode='42501';end if;
 return u;
end;
$$;
revoke all on function private.communication_inbox_user() from public,anon,authenticated,service_role;

-- Revoking consent permanently suppresses existing pilot receipts, even after
-- opting back in. A row lock at publication serializes with this trigger.
create function private.communication_pilot_revoke_consent()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.channel='in_app' and old.opted_in and (tg_op='DELETE' or new.opted_in is distinct from true) then
  update private.communication_in_app_pilot_receipts set consent_revoked_at=coalesce(consent_revoked_at,clock_timestamp()) where recipient_id=old.profile_id;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end;
$$;
revoke all on function private.communication_pilot_revoke_consent() from public,anon,authenticated,service_role;
create trigger communication_pilot_revoke_consent
after update of opted_in or delete on private.communication_preferences
for each row execute function private.communication_pilot_revoke_consent();

create function public.communication_in_app_pilot_status(p_draft_id uuid,p_revision integer)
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
  eligible:=coalesce(lang is not null and (c.audience='all' or c.audience=lang) and e->>'fingerprint'=c.eligibility_fingerprint and not exists(select 1 from private.communication_in_app_pilot_receipts r where r.plan_id=c.id),false);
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
create function public.communication_in_app_pilot_set_enabled(p_enabled boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 if p_enabled is null then raise exception 'invalid_value' using errcode='22023';end if;
 update private.communication_in_app_pilot_control set enabled=p_enabled where singleton;
 if not found then raise exception 'pilot_control_unavailable';end if;
 return p_enabled;
end;
$$;
create function public.communication_in_app_pilot_publish(p_plan_id uuid,p_language text,p_expected_count integer,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); c private.communication_campaign_plans%rowtype; d private.communication_drafts%rowtype; lang text; allowed boolean; e jsonb; r private.communication_in_app_pilot_receipts%rowtype;
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true or p_expected_count is distinct from 1 or p_language is null or p_language not in ('en','es') then raise exception 'explicit_owner_confirmation_required' using errcode='22023';end if;
 select enabled into allowed from private.communication_in_app_pilot_control where singleton for update;
 if allowed is distinct from true then raise exception 'pilot_paused' using errcode='42501';end if;
 select * into c from private.communication_campaign_plans where id=p_plan_id and owner_id=u and channel='in_app' and cancelled_at is null for update;
 if not found then raise exception 'plan_unavailable' using errcode='42501';end if;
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
create function public.communication_in_app_pilot_withdraw(p_receipt_id uuid,p_confirm boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 update private.communication_in_app_pilot_receipts set withdrawn_at=coalesce(withdrawn_at,clock_timestamp()) where id=p_receipt_id and owner_id=auth.uid();
 if not found then raise exception 'receipt_unavailable' using errcode='42501';end if;
 return true;
end;
$$;

create function public.communication_announcements_list()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid; consent boolean;
begin
 u:=private.communication_inbox_user();
 consent:=exists(select 1 from private.communication_preferences where profile_id=u and channel='in_app' and opted_in);
 return jsonb_build_object('opted_in',consent,'items',case when not consent then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'language',r.language,'title',r.title,'body',r.body,'published_at',r.published_at,'read_at',r.read_at,'is_test',true) order by r.published_at desc,r.id)
 from (select r0.* from private.communication_in_app_pilot_receipts r0 join private.communication_campaign_plans c on c.id=r0.plan_id where r0.recipient_id=u and r0.withdrawn_at is null and r0.consent_revoked_at is null and c.cancelled_at is null order by r0.published_at desc,r0.id limit 100)r),'[]'::jsonb) end);
end;
$$;
create function public.communication_announcements_mark_read(p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid;
begin
 u:=private.communication_inbox_user();
 perform 1 from private.communication_preferences where profile_id=u and channel='in_app' and opted_in for share;
 if not found then raise exception 'consent_required' using errcode='42501';end if;
 update private.communication_in_app_pilot_receipts r set read_at=coalesce(r.read_at,clock_timestamp())
 where r.id=p_id and r.recipient_id=u and r.withdrawn_at is null and r.consent_revoked_at is null and exists(select 1 from private.communication_campaign_plans c where c.id=r.plan_id and c.cancelled_at is null);
 if not found then raise exception 'announcement_unavailable' using errcode='42501';end if;
 return true;
end;
$$;
revoke all on function public.communication_in_app_pilot_status(uuid,integer),public.communication_in_app_pilot_set_enabled(boolean),public.communication_in_app_pilot_publish(uuid,text,integer,boolean),public.communication_in_app_pilot_withdraw(uuid,boolean),public.communication_announcements_list(),public.communication_announcements_mark_read(uuid) from public,anon,authenticated,service_role;
grant execute on function public.communication_in_app_pilot_status(uuid,integer),public.communication_in_app_pilot_set_enabled(boolean),public.communication_in_app_pilot_publish(uuid,text,integer,boolean),public.communication_in_app_pilot_withdraw(uuid,boolean),public.communication_announcements_list(),public.communication_announcements_mark_read(uuid) to authenticated;
