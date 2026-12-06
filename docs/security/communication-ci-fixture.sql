-- Disposable PostgreSQL fixture only. Never run against Supabase or production.
-- All accounts, sessions, addresses, device tokens and IDs are synthetic.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema private;
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema auth,public to anon,authenticated,service_role;
create table auth.users (
 id uuid primary key, email text, email_confirmed_at timestamptz,
 deleted_at timestamptz, is_anonymous boolean default false, banned_until timestamptz,
 created_at timestamptz default now(), last_sign_in_at timestamptz
);
create table auth.sessions (
 id uuid primary key, user_id uuid not null references auth.users(id), aal text, not_after timestamptz
);
create table public.profiles (
 id uuid primary key references auth.users(id), onboarding_completed boolean default true, app_language text, display_name text
);
create table private.app_admins (profile_id uuid primary key references auth.users(id), active boolean not null, role text not null);
create table public.push_preferences (profile_id uuid primary key references auth.users(id), push_enabled boolean not null, updated_at timestamptz not null default now());
create table public.push_devices (
 id uuid primary key, profile_id uuid not null references auth.users(id), installation_id uuid not null,
 platform text, environment text, enabled boolean not null, invalidated_at timestamptz, token text, updated_at timestamptz not null default now()
);
create function auth.jwt() returns jsonb language sql stable set search_path='' as $$
 select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
create function auth.uid() returns uuid language sql stable set search_path='' as $$
 select nullif(auth.jwt()->>'sub','')::uuid
$$;
-- Only the minimal role lookup is simulated; real Supabase auth is a separate release gate.
create function public.get_app_admin_role() returns text language sql stable security definer set search_path='' as $$
 select a.role from private.app_admins a where a.profile_id=auth.uid() and a.active
$$;
create function private.require_app_owner() returns void language plpgsql security definer set search_path='' as $$
begin
 if public.get_app_admin_role() is distinct from 'APP_OWNER' then
  raise exception 'app_owner_required' using errcode='42501';
 end if;
 if (auth.jwt()->>'aal') is distinct from 'aal2' then
  raise exception 'mfa_required' using errcode='42501';
 end if;
end;
$$;
revoke all on function private.require_app_owner() from public,anon,authenticated,service_role;
insert into auth.users(id,email,email_confirmed_at) values
 ('10000000-0000-4000-8000-000000000001','owner@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000002','member@example.invalid',now()),
 ('10000000-0000-4000-8000-000000000003','church@example.invalid',now());
insert into auth.sessions(id,user_id,aal) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','aal2'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','aal2'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','aal2');
insert into public.profiles(id,app_language) select id,'en' from auth.users;
insert into private.app_admins values
 ('10000000-0000-4000-8000-000000000001',true,'APP_OWNER'),
 ('10000000-0000-4000-8000-000000000003',true,'CHURCH_ADMIN');
insert into public.push_preferences(profile_id,push_enabled) values('10000000-0000-4000-8000-000000000001',true);
insert into public.push_devices(id,profile_id,installation_id,platform,environment,enabled,token)
values('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','31000000-0000-4000-8000-000000000001','ios','production',true,repeat('a',64));
