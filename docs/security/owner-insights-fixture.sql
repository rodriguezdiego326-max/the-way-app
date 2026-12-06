-- Disposable metadata-only fixtures for Build 217. Never use in production.
create table public.bible_reading_history(id uuid primary key default gen_random_uuid(),user_id uuid not null,updated_at timestamptz);
create table public.walks(id uuid primary key default gen_random_uuid(),user_id uuid not null,status text,finished_at timestamptz);
create table public.current_studies(id uuid primary key default gen_random_uuid(),profile_id uuid not null,created_at timestamptz);
create table public.church_memberships(id uuid primary key default gen_random_uuid(),profile_id uuid not null,church_id uuid not null,membership_status text);
create table public.church_groups(id uuid primary key,church_id uuid not null);
create table public.church_group_memberships(id uuid primary key default gen_random_uuid(),group_id uuid not null,profile_id uuid not null,status text);
create table public.circles(id uuid primary key);
create table public.circle_members(id uuid primary key default gen_random_uuid(),circle_id uuid not null,profile_id uuid not null);
create table public.church_studies(id uuid primary key default gen_random_uuid(),church_id uuid not null,status text,published_at timestamptz);
create table private.welcome_email_jobs(id uuid primary key default gen_random_uuid(),user_id uuid not null,status text,created_at timestamptz);
create table private.onboarding_reminder_deliveries(id uuid primary key default gen_random_uuid(),user_id uuid not null,status text,created_at timestamptz);
do $f$ declare t text; begin
 foreach t in array array['public.bible_reading_history','public.walks','public.current_studies','public.church_memberships','public.church_groups','public.church_group_memberships','public.circles','public.circle_members','public.church_studies','private.welcome_email_jobs','private.onboarding_reminder_deliveries'] loop
  execute 'alter table '||t||' enable row level security';
  execute 'revoke all on '||t||' from public,anon,authenticated,service_role';
 end loop;
end $f$;
