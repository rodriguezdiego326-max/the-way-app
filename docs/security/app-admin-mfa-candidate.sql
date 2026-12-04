-- Staged candidate: DO NOT apply until the new mobile MFA gate has passed
-- device verification. Preserve role discovery and church-scoped permissions.
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path='' as $fn$
 select auth.uid() is not null
   and coalesce(auth.jwt()->>'aal'='aal2',false)
   and exists(select 1 from private.app_admins aa
              where aa.profile_id=auth.uid() and aa.active=true);
$fn$;
