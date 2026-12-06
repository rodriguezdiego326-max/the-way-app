-- Build 215 duplicate-delivery hardening candidate; NOT deployed.
-- Apply after audit and emergency pause candidates in isolated staging.
-- Stop administrative delivery workers during install; no production sender added.
begin;
lock table private.communication_external_tests, private.communication_branded_owner_attempts in share row exclusive mode;

-- One unresolved owner-test attempt per owner + draft + channel across
-- revisions, languages and plain/branded email paths. This is deliberately
-- stricter than the existing immutable per-revision attempt constraints.
create table private.communication_owner_test_guard (
 owner_id uuid not null references auth.users(id) on delete cascade,
 draft_id uuid not null,
 channel text not null check(channel in ('email','push')),
 source_kind text not null check(source_kind in ('external','branded')),
 source_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(owner_id,draft_id,channel),
 unique(source_kind,source_id),
 check(source_kind<>'branded' or channel='email')
);
alter table private.communication_owner_test_guard enable row level security;
revoke all on private.communication_owner_test_guard from public,anon,authenticated,service_role;

-- Fail atomically if historical unresolved attempts overlap. Do not erase,
-- guess or automatically resolve ambiguous outcomes during migration.
insert into private.communication_owner_test_guard(owner_id,draft_id,channel,source_kind,source_id)
select owner_id,draft_id,channel,'external',id from private.communication_external_tests
 where status in ('reserved','attempting','unknown')
union all
select owner_id,draft_id,'email','branded',id from private.communication_branded_owner_attempts
 where status in ('reserved','attempting','unknown');

create function private.communication_owner_test_guard_transition()
returns trigger language plpgsql security definer set search_path='' as $$
declare mode_name text; channel_name text; acquired uuid;
begin
 if tg_table_schema<>'private' then raise exception 'invalid_guard_source';end if;
 if tg_table_name='communication_external_tests' then mode_name:='external';channel_name:=new.channel;
 elsif tg_table_name='communication_branded_owner_attempts' then mode_name:='branded';channel_name:='email';
 else raise exception 'invalid_guard_source';end if;
 if tg_op='INSERT' then
  if new.status<>'reserved' then raise exception 'reservation_required' using errcode='42501';end if;
  insert into private.communication_owner_test_guard(owner_id,draft_id,channel,source_kind,source_id)
   values(new.owner_id,new.draft_id,channel_name,mode_name,new.id)
   on conflict(owner_id,draft_id,channel) do nothing returning source_id into acquired;
  if acquired is null then raise exception 'unresolved_owner_test' using errcode='42501';end if;
  return new;
 end if;
 if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
  or new.draft_id is distinct from old.draft_id or new.draft_revision is distinct from old.draft_revision
  or new.language is distinct from old.language then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 if mode_name='external' then
  if new.channel is distinct from old.channel then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 end if;
 if new.status is not distinct from old.status then return new;end if;
 if not ((old.status='reserved' and new.status in ('attempting','blocked'))
     or (old.status='attempting' and new.status in ('accepted','failed','unknown'))) then
  raise exception 'invalid_attempt_transition' using errcode='42501';
 end if;
 if new.status in ('accepted','failed','blocked') then
  delete from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 else
  perform 1 from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 end if;
 return new;
end;
$$;
revoke all on function private.communication_owner_test_guard_transition() from public,anon,authenticated,service_role;
-- AFTER insert is intentional: no orphan guard for an INSERT ... ON CONFLICT
-- DO NOTHING, and the claim is acquired before the reservation transaction commits.
create trigger communication_owner_test_guard_external after insert or update on private.communication_external_tests
 for each row execute function private.communication_owner_test_guard_transition();
create trigger communication_owner_test_guard_branded after insert or update on private.communication_branded_owner_attempts
 for each row execute function private.communication_owner_test_guard_transition();

-- Idempotent outcome recording: retry of the same DATABASE result write
-- is safe, never retry a provider call. Conflicting terminal results cannot
-- overwrite history. Preserve existing service-only ACLs and function identity.
create or replace function public.communication_external_record(p_id uuid,p_owner_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('accepted','failed','unknown') then raise exception 'invalid_result' using errcode='22023';end if;
 update private.communication_external_tests set status=p_status,finished_at=clock_timestamp()
 where id=p_id and owner_id=p_owner_id and status='attempting';
 if found then return true;end if;
 return exists(select 1 from private.communication_external_tests where id=p_id and owner_id=p_owner_id and status=p_status);
end;
$$;
create or replace function public.communication_branded_owner_record(p_id uuid,p_owner_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_status is null or p_status not in ('accepted','failed','unknown') then raise exception 'invalid_result' using errcode='22023';end if;
 update private.communication_branded_owner_attempts set status=p_status,finished_at=clock_timestamp()
 where id=p_id and owner_id=p_owner_id and status='attempting';
 if found then return true;end if;
 return exists(select 1 from private.communication_branded_owner_attempts where id=p_id and owner_id=p_owner_id and status=p_status);
end;
$$;
revoke all on function public.communication_external_record(uuid,uuid,text),public.communication_branded_owner_record(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.communication_external_record(uuid,uuid,text),public.communication_branded_owner_record(uuid,uuid,text) to service_role;

commit;
