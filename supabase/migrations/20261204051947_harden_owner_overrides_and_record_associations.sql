-- Owner role discovery remains available before MFA, but all owner overrides
-- require AAL2. Keep the explicit MFA errors and entitlement preview semantics.
create or replace function private.is_app_owner()
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null
 and coalesce(auth.jwt()->>'aal'='aal2',false)
 and exists(select 1 from private.app_admins where profile_id=auth.uid() and role='APP_OWNER' and active=true);
$$;
create or replace function private.require_app_owner()
returns void language plpgsql security definer set search_path='' as $$
begin
 if public.get_app_admin_role() is distinct from 'APP_OWNER' then
  raise exception 'app_owner_required' using errcode='42501';
 end if;
 if (auth.jwt()->>'aal') is distinct from 'aal2' then
  raise exception 'mfa_required' using errcode='42501';
 end if;
end;
$$;
create or replace function public.owner_portal_access()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.get_app_admin_role() is distinct from 'APP_OWNER' then
  raise exception 'owner_required' using errcode='42501';
 end if;
 if (auth.jwt()->>'aal') is distinct from 'aal2' then
  raise exception 'mfa_required' using errcode='42501';
 end if;
 return jsonb_build_object('authorized',true,'stage','access_foundation');
end;
$$;
create or replace function private.membership_preview_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'not_authenticated' using errcode='42501'; end if;
 return jsonb_build_object(
  'owner',coalesce(public.get_app_admin_role()='APP_OWNER',false),
  'subscription',public.resolve_complimentary_access(auth.uid(),null,'subscription'),
  'translation',public.resolve_complimentary_access(auth.uid(),null,'translation')
 );
end;
$$;
-- RLS on each parent table also applies to the subqueries.
alter policy insert_own_prayer_updates on public.prayer_updates
with check (user_id=(select auth.uid()) and exists(
 select 1 from public.prayers p where p.id=prayer_updates.prayer_id and p.user_id=(select auth.uid())
));
alter policy update_own_prayer_updates on public.prayer_updates
using (user_id=(select auth.uid()))
with check (user_id=(select auth.uid()) and exists(
 select 1 from public.prayers p where p.id=prayer_updates.prayer_id and p.user_id=(select auth.uid())
));
alter policy update_own_prayer_acknowledgements on public.prayer_acknowledgements
using (user_id=(select auth.uid()))
with check (user_id=(select auth.uid()) and profile_id=(select auth.uid()) and exists(
 select 1 from public.shared_prayers sp where sp.id=prayer_acknowledgements.shared_prayer_id
));
-- Keep standalone notes (NULL parent) and notes attached to visible church sermons.
alter policy insert_own_sermon_notes on public.sermon_notes
with check (profile_id=(select auth.uid()) and (sermon_id is null or exists(
 select 1 from public.sermons s where s.id=sermon_notes.sermon_id
)));
alter policy update_own_sermon_notes on public.sermon_notes
using (profile_id=(select auth.uid()))
with check (profile_id=(select auth.uid()) and (sermon_id is null or exists(
 select 1 from public.sermons s where s.id=sermon_notes.sermon_id
)));
