-- Release candidate only. Install in a single transaction with the reviewed
-- deletion procedure. Do not switch an existing deployment to this piecemeal.
-- This entry point is exclusively for the service after Auth verifies the JWT.
create schema account_closure;
revoke all on schema account_closure from public, anon, authenticated, service_role;
grant usage on schema account_closure to service_role;
-- A second request must not repeat the erasure between data commit
-- and Auth deletion. This is a short lease, never a deletion history.
create table account_closure.in_flight (
  account_id uuid primary key references auth.users(id) on delete cascade,
  attempt uuid not null,
  expires_at timestamptz not null
);
alter table account_closure.in_flight enable row level security;
revoke all on account_closure.in_flight from public, anon, authenticated, service_role;

-- A confirmed data deletion can outlive the retry lease if Auth fails.
-- Keep only the unresolved Auth id. Its removal cascades with the login.
create table account_closure.pending_auth (
  account_id uuid primary key references auth.users(id) on delete cascade
);
alter table account_closure.pending_auth enable row level security;
revoke all on account_closure.pending_auth from public,anon,authenticated,service_role;

-- Check after the write passes caller permissions. A profile creation
-- racing an erasure must serialize on the same identity. A later login
-- with a new UUID remains independent of this one.
create function account_closure.check_new_profile()
returns trigger language plpgsql security definer set search_path='' set lock_timeout='3s' as $guard$
begin
  if tg_op='UPDATE' and old.id=new.id then return null; end if;
  perform 1 from auth.users u where u.id=new.id for key share;
  if exists(select from account_closure.pending_auth p where p.account_id=new.id) then
    raise exception 'account closure pending' using errcode='PT409';
  end if;
  return null;
end;
$guard$;
revoke all on function account_closure.check_new_profile() from public,anon,authenticated,service_role;
create trigger prevent_closed_profile_return after insert or update of id on public.profiles
 for each row execute function account_closure.check_new_profile();

create function account_closure.erase_data(
  p_user_id uuid, p_session uuid, p_app_version text, p_attempt uuid
) returns boolean
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $body$
declare
  deadline timestamptz;
begin
  -- Serialize against login removal. A sign-out that wins the lock must
  -- prevent the data commit, even if getUser has already returned.
  perform 1 from auth.users u where u.id = p_user_id
    and u.deleted_at is null and (u.banned_until is null or u.banned_until <= clock_timestamp())
    for update;
  if not found then return false; end if;
  select s.not_after into deadline from auth.sessions s
    where s.id = p_session and s.user_id = p_user_id for share;
  if not found or (deadline is not null and deadline <= clock_timestamp()) then
    return false;
  end if;
  if p_attempt is null then return false; end if;
  insert into account_closure.in_flight as held(account_id,attempt,expires_at)
    values(p_user_id,p_attempt,clock_timestamp()+interval '90 seconds')
    on conflict(account_id) do update set attempt=excluded.attempt, expires_at=excluded.expires_at
    where held.expires_at <= clock_timestamp();
  if not found then
    raise exception 'account closure in progress' using errcode='PT409';
  end if;
  -- Recheck the session deadline after any wait on another writer.
  if deadline is not null and deadline <= clock_timestamp() then
    raise exception 'session ended' using errcode='PT401';
  end if;
  insert into account_closure.pending_auth(account_id) values(p_user_id)
    on conflict(account_id) do nothing;
  perform public.delete_account_data(p_user_id, p_app_version);
  update account_closure.in_flight set expires_at=clock_timestamp()+interval '90 seconds'
    where account_id=p_user_id and attempt=p_attempt;
  return true;
end;
$body$;
revoke all on function account_closure.erase_data(uuid,uuid,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function account_closure.erase_data(uuid,uuid,text,uuid) to service_role;

-- The exposed route does not inherit the privileges of the function owner.
create function public.delete_account_for_session_v1(
  p_user_id uuid, p_session uuid, p_app_version text, p_attempt uuid
) returns boolean
language sql security invoker set search_path = ''
as $entry$
  select account_closure.erase_data(p_user_id, p_session, p_app_version, p_attempt)
$entry$;
revoke all on function public.delete_account_for_session_v1(uuid,uuid,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_account_for_session_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function public.delete_account_data(uuid,text) from public, anon, authenticated, service_role;

-- Only the service attempt that received a definite Auth failure may
-- release its lease early. An ambiguous network failure relies on expiry.
create function account_closure.release_attempt(p_user_id uuid,p_attempt uuid)
returns void language sql security definer set search_path='' as $body$
  delete from account_closure.in_flight where account_id=p_user_id and attempt=p_attempt
$body$;
revoke all on function account_closure.release_attempt(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function account_closure.release_attempt(uuid,uuid) to service_role;
create function public.release_closure_attempt_v1(p_user_id uuid,p_attempt uuid)
returns void language sql security invoker set search_path='' as $body$
  select account_closure.release_attempt(p_user_id,p_attempt)
$body$;
revoke all on function public.release_closure_attempt_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.release_closure_attempt_v1(uuid,uuid) to service_role;

-- Operator only. No customer, service or public RPC. Run one batch at a
-- time. Expiration does not confirm closure or authorize deleting a user.
create index in_flight_expiry on account_closure.in_flight(expires_at,account_id);
create function account_closure.clean_expired()
returns integer language sql security invoker set search_path='' as $cleanup$
 with due as materialized (
   select account_id,attempt from account_closure.in_flight
   where expires_at<=statement_timestamp()
   order by expires_at,account_id limit 100 for update skip locked
 ), removed as (
   delete from account_closure.in_flight i using due
   where i.account_id=due.account_id and i.attempt=due.attempt
     and i.expires_at<=statement_timestamp()
   returning 1
 )
 select count(*)::integer from removed
$cleanup$;
revoke all on function account_closure.clean_expired() from public,anon,authenticated,service_role;

-- The setup screen may check the caller's own outstanding deletion.
-- No caller-supplied identifier and no access to the marker table.
create function private.solapath_removal_pending_v1()
returns boolean language plpgsql stable security definer set search_path='' as $status$
declare
 actor uuid:=auth.uid();
 sid uuid:=nullif(auth.jwt()->>'session_id','')::uuid;
begin
 if actor is null or sid is null or not exists(
  select from auth.sessions s join auth.users u on u.id=s.user_id
  where s.id=sid and s.user_id=actor and (s.not_after is null or s.not_after>statement_timestamp())
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 then raise exception 'session unavailable' using errcode='42501'; end if;
 return exists(select from account_closure.pending_auth p where p.account_id=actor);
end;
$status$;
revoke all on function private.solapath_removal_pending_v1() from public,anon,authenticated,service_role;
grant execute on function private.solapath_removal_pending_v1() to authenticated;
create function public.my_account_removal_pending_v1()
returns boolean language sql stable security invoker set search_path='' as $status$
 select private.solapath_removal_pending_v1()
$status$;
revoke all on function public.my_account_removal_pending_v1() from public,anon,authenticated,service_role;
grant execute on function public.my_account_removal_pending_v1() to authenticated;

-- Billing and Ask must stop admitting new requests after the data step,
-- even if Auth is slow or returns a definite failure. The deletion retry
-- uses its own Auth checks above and still works without a profile.
-- Require the reviewed session bridge. Do not replace a changed predicate.
do $check$
begin
 if (select prosrc from pg_proc where oid='billing_candidate.check_active_session(uuid,uuid)'::regprocedure)
    is distinct from $expected$
 select exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null)
$expected$
 then raise exception 'review billing session predicate'; end if;
end;
$check$;
create or replace function billing_candidate.check_active_session(p_account uuid,p_session uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null
 and exists(select from public.profiles p where p.id=p_account)
 and not exists(select from account_closure.pending_auth p where p.account_id=p_account)
 and not exists(select from account_closure.in_flight f where f.account_id=p_account and f.expires_at>statement_timestamp()))
$$;
revoke all on function billing_candidate.check_active_session(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.check_active_session(uuid,uuid) to service_role;
