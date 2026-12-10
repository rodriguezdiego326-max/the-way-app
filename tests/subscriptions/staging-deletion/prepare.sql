-- Isolated, empty Stage A only. Neither the user nor the function can arm a run through the API.
do $$
begin
  if exists (select from auth.users) or exists (select from auth.sessions)
     or exists (select from public.profiles) or exists (select from public.account_deletion_audit)
     or exists (select from private.app_admins)
     or to_regclass('cron.job') is not null or public.billing_release_enabled() is distinct from false
     or not exists (select from billing_candidate.grace_config where singleton and not enabled)
     or not exists (select from billing_candidate.purchase_binding_config where singleton and not enabled)
     or not exists (select from billing_candidate.feature_enforcement_config where singleton and not enabled)
     or exists (select from pg_trigger t join pg_class c on c.oid=t.tgrelid
        where not t.tgisinternal and (c.relnamespace in ('public'::regnamespace,'private'::regnamespace,'billing_candidate'::regnamespace)
          or t.tgrelid='auth.users'::regclass)) then
    raise exception 'not empty disabled staging';
  end if;
end $$;

create table private.deletion_rehearsal (
  revision text primary key check(revision ~ '^[0-9a-f]{40}$'),
  prepared_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null check(expires_at <= prepared_at+interval '20 minutes'),
  claimed_at timestamptz,
  block_data uuid references public.profiles(id) on delete restrict,
  block_auth uuid references auth.users(id) on delete restrict,
  check (num_nonnulls(block_data,block_auth)<=1)
);
alter table private.deletion_rehearsal enable row level security;
revoke all on private.deletion_rehearsal from public,anon,authenticated,service_role;
create index on private.deletion_rehearsal(block_data);
create index on private.deletion_rehearsal(block_auth);
