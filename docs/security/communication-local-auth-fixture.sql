-- Local disposable Supabase only. Use real Auth tables, roles and auth.uid()/jwt().
create schema if not exists private;
create extension if not exists pgcrypto with schema extensions;
create table public.profiles (
 id uuid primary key references auth.users(id), onboarding_completed boolean default true, app_language text, display_name text
);
create table private.app_admins (profile_id uuid primary key references auth.users(id), active boolean not null, role text not null);
create table public.push_preferences (profile_id uuid primary key references auth.users(id), push_enabled boolean not null, updated_at timestamptz not null default now());
create table public.push_devices (
 id uuid primary key, profile_id uuid not null references auth.users(id), installation_id uuid not null,
 platform text, environment text, enabled boolean not null, invalidated_at timestamptz, token text, updated_at timestamptz not null default now()
);

-- Minimal app authorization prerequisites; role lookup matches inspected production function.
create function public.get_app_admin_role() returns text language sql stable security definer set search_path='' as $$
  SELECT aa.role FROM private.app_admins aa
  WHERE aa.profile_id = auth.uid() AND aa.active = true LIMIT 1;
$$;
revoke all on function public.get_app_admin_role() from public,anon,authenticated,service_role;
grant execute on function public.get_app_admin_role() to authenticated;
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
alter table public.profiles enable row level security;
alter table public.push_preferences enable row level security;
alter table public.push_devices enable row level security;
alter table private.app_admins enable row level security;
revoke all on public.profiles,public.push_preferences,public.push_devices,private.app_admins from public,anon,authenticated,service_role;
