-- Claimants may submit evidence and withdraw their own pending request.
-- Review and verification metadata is exclusively server-managed.
revoke insert, update on table public.church_admin_claims from public, anon, authenticated;
revoke insert (id,profile_id,church_id,requested_role,status,created_at,updated_at,reviewed_at,reviewed_by_profile_id,evidence_staff_url,evidence_church_contact,pastor_verification_status,pastor_verification_checks,pastor_verification_note,pastor_verified_at,pastor_verified_by_profile_id),
update (id,profile_id,church_id,requested_role,status,created_at,updated_at,reviewed_at,reviewed_by_profile_id,evidence_staff_url,evidence_church_contact,pastor_verification_status,pastor_verification_checks,pastor_verification_note,pastor_verified_at,pastor_verified_by_profile_id)
on table public.church_admin_claims from public, anon, authenticated;
grant insert (church_id,requested_role,evidence_staff_url,evidence_church_contact,pastor_verification_status)
on table public.church_admin_claims to authenticated;
grant update (status) on table public.church_admin_claims to authenticated;
alter policy insert_own_church_admin_claims on public.church_admin_claims
with check (
  profile_id=(select auth.uid()) and status='pending'
  and reviewed_at is null and reviewed_by_profile_id is null
  and pastor_verified_at is null and pastor_verified_by_profile_id is null
  and pastor_verification_note is null and cardinality(pastor_verification_checks)=0
  and exists(select 1 from public.church_memberships cm where cm.church_id=church_admin_claims.church_id and cm.profile_id=(select auth.uid()))
  and (
    (requested_role='PASTOR' and pastor_verification_status='pending'
      and nullif(btrim(evidence_staff_url),'') is not null
      and nullif(btrim(evidence_church_contact),'') is not null)
    or
    (requested_role in ('CHURCH_ADMIN','ELDER','DEACON','LEADER') and pastor_verification_status='not_required')
  )
);
-- Preserve the existing withdrawal policy; the column grant permits only status.
alter policy withdraw_own_pending_church_admin_claims on public.church_admin_claims
using (profile_id=(select auth.uid()) and status='pending')
with check (profile_id=(select auth.uid()) and status='withdrawn');
