-- Staging V2 only. This file is intentionally outside the production migrations.
do $$
begin
  if not exists (
    select 1 from auth.users
    where id = '86282b29-ff25-40d3-a971-19405976320d'::uuid
      and email = 'solapath-qualification-v2-a17-a@example.invalid'
  ) then
    raise exception 'Expected staging fixture is absent';
  end if;
end $$;

create schema insights_staging_guard;
revoke all on schema insights_staging_guard from public, anon, authenticated;
grant usage on schema insights_staging_guard to service_role;

create table insights_staging_guard.sample_slots (
  language text primary key check (language in ('English', 'Spanish')),
  closes_at timestamptz not null,
  claimed_at timestamptz
);
alter table insights_staging_guard.sample_slots enable row level security;
revoke all on insights_staging_guard.sample_slots from public, anon, authenticated, service_role;
grant select (language, closes_at, claimed_at), update (claimed_at)
  on insights_staging_guard.sample_slots to service_role;

insert into insights_staging_guard.sample_slots (language, closes_at)
select language, statement_timestamp() + interval '40 minutes'
from (values ('English'), ('Spanish')) samples(language);

create function public.claim_staging_insights_sample(sample_language text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update insights_staging_guard.sample_slots
  set claimed_at = clock_timestamp()
  where language = sample_language
    and claimed_at is null
    and closes_at > clock_timestamp();
  return found;
end;
$$;

revoke all on function public.claim_staging_insights_sample(text) from public, anon, authenticated;
grant execute on function public.claim_staging_insights_sample(text) to service_role;
