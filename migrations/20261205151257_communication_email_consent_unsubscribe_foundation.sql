-- Phase 3C1: address-bound production email consent and private owner-only
-- unsubscribe protocol testing. No SMTP, queue, scheduler or production send RPC.
create table private.communication_email_enrollments (
 profile_id uuid primary key references auth.users(id) on delete cascade,
 generation uuid not null default gen_random_uuid(),
 address_hash text not null check(length(address_hash)=64),
 enrolled_at timestamptz not null default clock_timestamp(),
 revoked_at timestamptz
);
create table private.communication_email_unsubscribe_tests (
 profile_id uuid primary key references auth.users(id) on delete cascade,
 token_hash text not null unique check(length(token_hash)=64),
 generation uuid not null,
 issued_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 used_at timestamptz
);
alter table private.communication_email_enrollments enable row level security;
alter table private.communication_email_unsubscribe_tests enable row level security;
revoke all on private.communication_email_enrollments,private.communication_email_unsubscribe_tests from public,anon,authenticated,service_role;

create function private.communication_email_address_hash(p_email text)
returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(p_email,'UTF8')),'hex')
$$;
create function private.communication_email_eligible(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p join auth.users u on u.id=p.id
 join private.communication_preferences x on x.profile_id=p.id and x.channel='email' and x.opted_in
 join private.communication_email_enrollments e on e.profile_id=p.id and e.revoked_at is null
 where p.id=p_user and p.onboarding_completed is true and p.app_language in ('en','es')
 and u.deleted_at is null and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now())
 and u.email_confirmed_at is not null and u.email ~ '^[^[:space:][:cntrl:],;<>@"\\]+@[^[:space:][:cntrl:],;<>@"\\]+[.][^[:space:][:cntrl:],;<>@"\\]+$'
 and e.address_hash=private.communication_email_address_hash(u.email))
$$;
revoke all on function private.communication_email_address_hash(text),private.communication_email_eligible(uuid) from public,anon,authenticated,service_role;

-- Revocation is irreversible for a generation, even if the old address is restored.
create function private.communication_email_revoke_preference()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.channel='email' and old.opted_in and (tg_op='DELETE' or new.opted_in is distinct from true) then
  update private.communication_email_enrollments set revoked_at=coalesce(revoked_at,clock_timestamp()) where profile_id=old.profile_id;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end;
$$;
create trigger communication_email_revoke_preference after update of opted_in or delete on private.communication_preferences for each row execute function private.communication_email_revoke_preference();
create function private.communication_email_revoke_address()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.email is distinct from new.email or (old.email_confirmed_at is not null and new.email_confirmed_at is null) then
  update private.communication_email_enrollments set revoked_at=coalesce(revoked_at,clock_timestamp()) where profile_id=old.id;
 end if;
 return new;
end;
$$;
create trigger communication_email_revoke_address after update of email,email_confirmed_at on auth.users for each row execute function private.communication_email_revoke_address();
revoke all on function private.communication_email_revoke_preference(),private.communication_email_revoke_address() from public,anon,authenticated,service_role;

create function public.communication_email_enrollment_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid;
begin
 u:=private.communication_inbox_user();
 return jsonb_build_object('eligible',private.communication_email_eligible(u),
 'email_opted_in',exists(select 1 from private.communication_preferences where profile_id=u and channel='email' and opted_in),
 'confirmed_address',exists(select 1 from auth.users a where a.id=u and a.email_confirmed_at is not null and a.email ~ '^[^[:space:][:cntrl:],;<>@"\\]+@[^[:space:][:cntrl:],;<>@"\\]+[.][^[:space:][:cntrl:],;<>@"\\]+$'),
 'production_delivery_enabled',false);
end;
$$;
create function public.communication_email_enroll(p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid; address text;
begin
 u:=private.communication_inbox_user();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 select a.email into address from auth.users a where a.id=u and a.email_confirmed_at is not null and a.email ~ '^[^[:space:][:cntrl:],;<>@"\\]+@[^[:space:][:cntrl:],;<>@"\\]+[.][^[:space:][:cntrl:],;<>@"\\]+$' for share;
 if address is null then raise exception 'confirmed_email_required' using errcode='42501';end if;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' and opted_in for share;
 if not found then raise exception 'email_consent_required' using errcode='42501';end if;
 insert into private.communication_email_enrollments(profile_id,address_hash) values(u,private.communication_email_address_hash(address))
 on conflict(profile_id) do update set generation=gen_random_uuid(),address_hash=excluded.address_hash,enrolled_at=clock_timestamp(),revoked_at=null
 where communication_email_enrollments.revoked_at is not null or communication_email_enrollments.address_hash<>excluded.address_hash;
 return public.communication_email_enrollment_status();
end;
$$;

create function public.communication_email_test_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); e private.communication_email_unsubscribe_tests%rowtype;
begin
 perform private.communication_live_owner_session();
 select * into e from private.communication_email_unsubscribe_tests where profile_id=u;
 return jsonb_build_object('eligible',private.communication_email_eligible(u),'production_delivery_enabled',false,'test_state',
 case when e.used_at is not null then 'redeemed' when e.expires_at>now() then 'issued' when e.profile_id is not null then 'expired' else 'none' end);
end;
$$;
create function public.communication_email_test_token_issue(p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); g uuid; token text; expiry timestamptz;
begin
 perform private.communication_live_owner_session();
 if p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' and opted_in for share;
 if not found then raise exception 'email_consent_required' using errcode='42501';end if;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for share;
 if g is null or not private.communication_email_eligible(u) then raise exception 'address_bound_enrollment_required' using errcode='42501';end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 expiry:=clock_timestamp()+interval '15 minutes';
 insert into private.communication_email_unsubscribe_tests(profile_id,token_hash,generation,expires_at) values(u,private.communication_email_address_hash(token),g,expiry)
 on conflict(profile_id) do update set token_hash=excluded.token_hash,generation=excluded.generation,issued_at=clock_timestamp(),expires_at=excluded.expires_at,used_at=null;
 return jsonb_build_object('token',token,'expires_at',expiry,'scope','owner_only','email_sent',false);
end;
$$;

-- Test-only capability, not a production mailing-list token. The HTTP
-- handler accepts only POST, with the token in the body. Valid-format
-- invalid, expired, and replayed tokens are indistinguishable externally.
create function public.communication_email_test_unsubscribe(p_token text)
returns boolean language plpgsql security definer set search_path='' as $$
declare t private.communication_email_unsubscribe_tests%rowtype; u uuid; g uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 select profile_id into u from private.communication_email_unsubscribe_tests where token_hash=private.communication_email_address_hash(p_token);
 if u is null then return true;end if;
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
revoke all on function public.communication_email_enrollment_status(),public.communication_email_enroll(boolean),public.communication_email_test_status(),public.communication_email_test_token_issue(boolean),public.communication_email_test_unsubscribe(text) from public,anon,authenticated,service_role;
grant execute on function public.communication_email_enrollment_status(),public.communication_email_enroll(boolean),public.communication_email_test_status(),public.communication_email_test_token_issue(boolean) to authenticated;
grant execute on function public.communication_email_test_unsubscribe(text) to service_role;

-- Prior preview contracts retained, but count production-ready email enrollments only.
create or replace function private.communication_campaign_eligibility(p_channel text,p_audience text)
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
 (p_channel='email' and private.communication_email_eligible(p.id)) or
 (p_channel='push' and exists(select 1 from public.push_preferences x where x.profile_id=p.id and x.push_enabled)
 and exists(select 1 from public.push_devices d where d.profile_id=p.id and d.platform='ios' and d.environment='production' and d.enabled and d.invalidated_at is null and nullif(btrim(d.token),'') is not null)))
 )
 select jsonb_build_object('en',count(*) filter(where lang='en'),'es',count(*) filter(where lang='es'),'total',count(*),
 'fingerprint',encode(sha256(convert_to(coalesce(string_agg(id::text||':'||lang,',' order by id),''),'UTF8')),'hex')) from eligible
$$;
create or replace function public.communication_eligibility_preview(p_audience text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.require_app_owner();
 if p_audience is null or p_audience not in ('all','en','es') then raise exception 'invalid_audience' using errcode='22023'; end if;
 select jsonb_build_object('audience',p_audience,'completed_profiles',count(*),
  'in_app',count(*) filter(where exists(select 1 from private.communication_preferences c where c.profile_id=p.id and c.channel='in_app' and c.opted_in)),
  'email',count(*) filter(where private.communication_email_eligible(p.id)),
  'push',count(*) filter(where exists(select 1 from private.communication_preferences c where c.profile_id=p.id and c.channel='push' and c.opted_in)
    and exists(select 1 from public.push_preferences x where x.profile_id=p.id and x.push_enabled)
    and exists(select 1 from public.push_devices d where d.profile_id=p.id and d.platform='ios' and d.enabled and d.invalidated_at is null)),
  'delivery_enabled',false)
 into result from public.profiles p join auth.users u on u.id=p.id
 where p.onboarding_completed is true and (p_audience='all' or p.app_language=p_audience);
 return result;
end;
$$;
