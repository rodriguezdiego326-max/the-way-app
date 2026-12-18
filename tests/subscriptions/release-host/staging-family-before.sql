-- Previous Staging V2 definitions for offline comparison and rollback.
create or replace function billing_candidate.accept_family_seat(p_actor uuid,p_invitation uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare s billing_candidate.family_seats%rowtype;
begin
 select * into s from billing_candidate.family_seats
 where invitation_id=p_invitation and recipient_id=p_actor and state='pending'
 and expires_at>clock_timestamp() for update;
 if not found then return false; end if;
 if not billing_candidate.release_enabled() or billing_candidate.resolve_purchaser(s.purchaser_id)<>'family' then return false; end if;
 perform 1 from billing_candidate.family_membership_authoritative
 where family_id=s.family_id and account_id=s.purchaser_id and membership_id=s.purchaser_membership_id
 and role='OWNER' and adult_eligible for share;
 if not found then return false; end if;
 perform 1 from billing_candidate.family_membership_authoritative
 where family_id=s.family_id and account_id=s.recipient_id and membership_id=s.recipient_membership_id
 and role='ADULT' and adult_eligible for share;
 if not found then return false; end if;
 update billing_candidate.family_seats set state='accepted',accepted_at=clock_timestamp()
 where invitation_id=p_invitation;
 return true;
end; $$;
create or replace function private.billing_can_create_family_content(p_family uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid text; enabled boolean;
begin
 if actor is null or p_family is null or not private.is_family_account_member(p_family) then return false; end if;
 select c.enabled into enabled from billing_candidate.feature_enforcement_config c where c.singleton;
 if enabled is false then return true; end if;
 if enabled is distinct from true or not billing_candidate.release_enabled() then return false; end if;
 sid:=auth.jwt()->>'session_id';
 if sid is null or sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false; end if;
 if not billing_candidate.check_active_session(actor,sid::uuid) then return false; end if;
 return coalesce(public.get_app_admin_role()='APP_OWNER',false)
 or billing_candidate.resolve_purchaser(actor)='family'
 or billing_candidate.resolve_shared_family(actor)=p_family;
end; $$;
