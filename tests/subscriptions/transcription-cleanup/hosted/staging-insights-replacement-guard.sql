-- Staging V2 only. Preserve the original receipts and start the replacement window closed.
do $$
begin
  if not exists (
    select 1 from auth.users
    where id = '86282b29-ff25-40d3-a971-19405976320d'::uuid
      and email = 'solapath-qualification-v2-a17-a@example.invalid'
  ) then
    raise exception 'Expected staging fixture is absent';
  end if;
  if (select count(*) from insights_staging_guard.sample_slots) <> 2 or exists (
    select 1 from insights_staging_guard.sample_slots where closes_at > clock_timestamp()
  ) then
    raise exception 'Original staging window must be closed';
  end if;
end $$;

create table insights_staging_guard.replacement_sample_slots (
  language text primary key check (language in ('English', 'Spanish')),
  closes_at timestamptz not null,
  claimed_at timestamptz
);
alter table insights_staging_guard.replacement_sample_slots enable row level security;
revoke all on insights_staging_guard.replacement_sample_slots from public, anon, authenticated, service_role;
grant select (language, closes_at, claimed_at), update (claimed_at)
  on insights_staging_guard.replacement_sample_slots to service_role;

insert into insights_staging_guard.replacement_sample_slots (language, closes_at)
select language, '-infinity'::timestamptz
from (values ('English'), ('Spanish')) samples(language);

create function public.claim_staging_insights_replacement_sample(sample_language text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update insights_staging_guard.replacement_sample_slots
  set claimed_at = clock_timestamp()
  where language = sample_language
    and claimed_at is null
    and closes_at > clock_timestamp();
  return found;
end;
$$;

revoke all on function public.claim_staging_insights_replacement_sample(text) from public, anon, authenticated;
grant execute on function public.claim_staging_insights_replacement_sample(text) to service_role;
