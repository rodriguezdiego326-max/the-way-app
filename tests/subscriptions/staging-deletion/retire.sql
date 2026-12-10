-- Apply only after disabling the qualification launcher and inspecting cleanup.
do $$
begin
  if exists(select from private.deletion_rehearsal where block_data is not null or block_auth is not null)
    or exists(select from auth.users) or exists(select from auth.sessions)
    or exists(select from public.profiles)
    or exists(select from billing_candidate.daily_usage) or public.billing_release_enabled() is distinct from false
  then raise exception 'unresolved staging fixtures'; end if;
end $$;
drop table private.deletion_rehearsal;
