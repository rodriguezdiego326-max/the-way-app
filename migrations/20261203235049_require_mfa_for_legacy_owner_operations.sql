-- Apply the Owner Portal's assurance-level gate to all legacy owner-only RPCs.
-- Keep role discovery and ordinary church/member functionality unchanged.
create or replace function private.require_app_owner()
returns void language plpgsql security definer set search_path='' as $$
begin
  if not private.is_app_owner() then
    raise exception 'app_owner_required' using errcode='42501';
  end if;
  if (auth.jwt()->>'aal') is distinct from 'aal2' then
    raise exception 'mfa_required' using errcode='42501';
  end if;
end;
$$;
revoke all on function private.require_app_owner() from public,anon,authenticated,service_role;
