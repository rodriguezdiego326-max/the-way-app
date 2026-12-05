-- Phase 3C.3A: branded owner-only delivery. No audience or bulk send.
create table private.communication_branded_owner_control (
 singleton boolean primary key default true check(singleton),
 owner_id uuid references auth.users(id) on delete cascade,
 session_id uuid, expires_at timestamptz, footer_hash text,
 check((owner_id is null and session_id is null and expires_at is null and footer_hash is null) or
 (owner_id is not null and session_id is not null and expires_at is not null and footer_hash ~ '^[0-9a-f]{64}$'))
);
insert into private.communication_branded_owner_control(singleton) values(true);
create table private.communication_branded_owner_attempts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null, draft_id uuid not null references private.communication_drafts(id),
 draft_revision integer not null check(draft_revision>0), language text not null check(language in ('en','es')),
 generation uuid not null, address_hash text not null check(length(address_hash)=64),
 footer_hash text not null check(length(footer_hash)=64),
 status text not null default 'reserved' check(status in ('reserved','attempting','accepted','failed','unknown','blocked')),
 created_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
 token_hash text unique check(token_hash is null or length(token_hash)=64), token_expires_at timestamptz, unsubscribed_at timestamptz,
 unique(owner_id,draft_id,draft_revision,language)
);
alter table private.communication_branded_owner_control enable row level security;
alter table private.communication_branded_owner_attempts enable row level security;
revoke all on private.communication_branded_owner_control,private.communication_branded_owner_attempts from public,anon,authenticated,service_role;

create function public.communication_branded_owner_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare sid uuid; u uuid:=auth.uid();
begin
 sid:=private.communication_live_owner_session();
 return jsonb_build_object('eligible',private.communication_email_eligible(u),'bulk_enabled',false,
 'armed',exists(select 1 from private.communication_branded_owner_control c where singleton and owner_id=u and session_id=sid and expires_at>now()),
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'draft_id',t.draft_id,'revision',t.draft_revision,'language',t.language,'status',case when t.status in ('reserved','attempting') and t.created_at<now()-interval '2 minutes' then 'unknown' else t.status end,'created_at',t.created_at,'unsubscribed',t.unsubscribed_at is not null) order by t.created_at desc,t.id)
 from (select * from private.communication_branded_owner_attempts where owner_id=u order by created_at desc,id limit 40)t),'[]'::jsonb));
end;
$$;
create function public.communication_branded_owner_arm(p_confirm boolean,p_footer_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; u uuid:=auth.uid();
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true or p_footer_hash is null or p_footer_hash !~ '^[0-9a-f]{64}$' then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 if not private.communication_email_eligible(u) then raise exception 'address_bound_enrollment_required' using errcode='42501';end if;
 update private.communication_branded_owner_control set owner_id=u,session_id=sid,expires_at=clock_timestamp()+interval '5 minutes',footer_hash=p_footer_hash where singleton;
 if not found then raise exception 'control_unavailable';end if;
 return public.communication_branded_owner_status();
end;
$$;
create function public.communication_branded_owner_pause()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.communication_live_owner_session();
 update private.communication_branded_owner_control set owner_id=null,session_id=null,expires_at=null,footer_hash=null where singleton;
 return public.communication_branded_owner_status();
end;
$$;
create function public.communication_branded_owner_reserve(p_draft_id uuid,p_revision integer,p_language text,p_confirm boolean,p_footer_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; u uuid:=auth.uid(); c private.communication_branded_owner_control%rowtype; t private.communication_branded_owner_attempts%rowtype; g uuid; h text;
begin
 sid:=private.communication_live_owner_session();
 if p_confirm is distinct from true or p_draft_id is null or p_revision is null or p_revision<1 or p_language is null or p_language not in ('en','es') or p_footer_hash is null or p_footer_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_test_request' using errcode='22023';end if;
 select * into c from private.communication_branded_owner_control where singleton for update;
 if c.owner_id is distinct from u or c.session_id is distinct from sid or c.expires_at is null or c.expires_at<=clock_timestamp() or c.footer_hash is distinct from p_footer_hash then raise exception 'branded_tests_paused' using errcode='42501';end if;
 perform 1 from private.communication_drafts where id=p_draft_id and revision=p_revision and channel='email' and not archived for share;
 if not found then raise exception 'draft_conflict_or_wrong_channel' using errcode='22023';end if;
 select * into t from private.communication_branded_owner_attempts where owner_id=u and draft_id=p_draft_id and draft_revision=p_revision and language=p_language;
 if found then return jsonb_build_object('id',t.id,'created',false,'status',case when t.status in ('reserved','attempting') and t.created_at<clock_timestamp()-interval '2 minutes' then 'unknown' else t.status end);end if;
 if (select count(*) from private.communication_branded_owner_attempts where owner_id=u and created_at>clock_timestamp()-interval '1 hour')>=2 then raise exception 'test_rate_limit' using errcode='22023';end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for share;
 select generation,address_hash into g,h from private.communication_email_enrollments where profile_id=u and revoked_at is null for share;
 if g is null or not private.communication_email_eligible(u) then raise exception 'address_bound_enrollment_required' using errcode='42501';end if;
 insert into private.communication_branded_owner_attempts(owner_id,session_id,draft_id,draft_revision,language,generation,address_hash,footer_hash)
 values(u,sid,p_draft_id,p_revision,p_language,g,h,p_footer_hash) returning * into t;
 return jsonb_build_object('id',t.id,'created',true,'status','reserved');
end;
$$;
-- The only operation that obtains a destination is service-only. It consumes
-- the arm, revalidates live MFA, current draft, address and consent generation.
create function public.communication_branded_owner_claim(p_id uuid,p_owner_id uuid,p_footer_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.communication_branded_owner_control%rowtype; t private.communication_branded_owner_attempts%rowtype; d private.communication_drafts%rowtype; destination text; g uuid; h text; token text;
begin
 select * into c from private.communication_branded_owner_control where singleton for update;
 select * into t from private.communication_branded_owner_attempts where id=p_id and owner_id=p_owner_id for update;
 if not found or t.status<>'reserved' then return null;end if;
 select * into d from private.communication_drafts where id=t.draft_id and revision=t.draft_revision and channel='email' and not archived for share;
 select email into destination from auth.users where id=t.owner_id for share;
 perform 1 from private.communication_preferences where profile_id=t.owner_id and channel='email' for share;
 select generation,address_hash into g,h from private.communication_email_enrollments where profile_id=t.owner_id and revoked_at is null for share;
 if c.owner_id is distinct from t.owner_id or c.session_id is distinct from t.session_id or c.expires_at is null or c.expires_at<=clock_timestamp()
 or c.footer_hash is distinct from p_footer_hash or t.footer_hash is distinct from p_footer_hash
 or t.created_at<clock_timestamp()-interval '60 seconds' or d.id is null or destination is null
 or g is distinct from t.generation or h is distinct from t.address_hash or private.communication_email_address_hash(destination) is distinct from t.address_hash
 or not private.communication_email_eligible(t.owner_id)
 or not exists(select 1 from private.app_admins a where a.profile_id=t.owner_id and a.active and a.role='APP_OWNER')
 or not exists(select 1 from auth.sessions s where s.id=t.session_id and s.user_id=t.owner_id and s.aal='aal2' and (s.not_after is null or s.not_after>now()))
 then update private.communication_branded_owner_attempts set status='blocked',finished_at=clock_timestamp() where id=t.id;return null;end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 update private.communication_branded_owner_attempts set status='attempting',token_hash=private.communication_email_address_hash(token),token_expires_at=clock_timestamp()+interval '90 days' where id=t.id;
 update private.communication_branded_owner_control set owner_id=null,session_id=null,expires_at=null,footer_hash=null where singleton;
 return jsonb_build_object('id',t.id,'destination',destination,'language',t.language,'title',case when t.language='es' then d.title_es else d.title_en end,
 'body',case when t.language='es' then d.body_es else d.body_en end,'token',token);
end;
$$;
create function public.communication_branded_owner_record(p_id uuid,p_owner_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('accepted','failed','unknown') then raise exception 'invalid_result' using errcode='22023';end if;
 update private.communication_branded_owner_attempts set status=p_status,finished_at=clock_timestamp() where id=p_id and owner_id=p_owner_id and status='attempting';
 return found;
end;
$$;
-- Delivered owner test links remain usable for 90 days, without extending
-- the short-lived browser-only tokens or granting a general mailing list.
create function private.communication_branded_owner_unsubscribe(p_token text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid; g uuid; t private.communication_branded_owner_attempts%rowtype; token_digest text;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 token_digest:=private.communication_email_address_hash(p_token);
 select owner_id into u from private.communication_branded_owner_attempts where token_hash=token_digest;
 if u is null then return true;end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for update;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for update;
 select * into t from private.communication_branded_owner_attempts where owner_id=u and token_hash=token_digest for update;
 if not found or t.unsubscribed_at is not null or t.token_expires_at is null or t.token_expires_at<=clock_timestamp() or g is distinct from t.generation or not private.communication_email_eligible(u) then return true;end if;
 update private.communication_preferences set opted_in=false,updated_at=clock_timestamp() where profile_id=u and channel='email';
 update private.communication_branded_owner_attempts set unsubscribed_at=clock_timestamp() where id=t.id;
 return true;
end;
$$;
revoke all on function public.communication_branded_owner_status(),public.communication_branded_owner_arm(boolean,text),public.communication_branded_owner_pause(),public.communication_branded_owner_reserve(uuid,integer,text,boolean,text),public.communication_branded_owner_claim(uuid,uuid,text),public.communication_branded_owner_record(uuid,uuid,text),private.communication_branded_owner_unsubscribe(text) from public,anon,authenticated,service_role;
grant execute on function public.communication_branded_owner_status(),public.communication_branded_owner_arm(boolean,text),public.communication_branded_owner_pause(),public.communication_branded_owner_reserve(uuid,integer,text,boolean,text) to authenticated;
grant execute on function public.communication_branded_owner_claim(uuid,uuid,text),public.communication_branded_owner_record(uuid,uuid,text) to service_role;
-- Keep existing browser endpoint and its generic response; look up delivery
-- capabilities only if not a short-lived test capability.
create or replace function public.communication_email_test_unsubscribe(p_token text)
returns boolean language plpgsql security definer set search_path='' as $$
declare t private.communication_email_unsubscribe_tests%rowtype; u uuid; g uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 select profile_id into u from private.communication_email_unsubscribe_tests where token_hash=private.communication_email_address_hash(p_token);
 if u is null then return private.communication_branded_owner_unsubscribe(p_token);end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for update;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for update;
 select * into t from private.communication_email_unsubscribe_tests where profile_id=u and token_hash=private.communication_email_address_hash(p_token) for update;
 if not found or t.used_at is not null or t.expires_at<=clock_timestamp() or g is distinct from t.generation then return true;end if;
 if not private.communication_email_eligible(u) then return true;end if;
 update private.communication_preferences set opted_in=false,updated_at=clock_timestamp() where profile_id=u and channel='email';
 update private.communication_email_unsubscribe_tests set used_at=clock_timestamp() where profile_id=u and token_hash=t.token_hash;
 return true;
end;
$$;
