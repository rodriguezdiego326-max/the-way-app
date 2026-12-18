-- OFFLINE release candidate: use the real family membership schema instead
-- of the fixture. Adult role alone is not proof of adult eligibility.
-- No self-asserted age or user metadata is accepted. Until a trusted adult
-- eligibility process exists, the empty attestation table prevents allocation.
create table billing_candidate.family_adult_eligibility(
 membership_id uuid primary key references public.family_account_memberships(id) on delete cascade,
 account_id uuid not null references public.profiles(id) on delete cascade,
 verified_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 check(isfinite(verified_at) and isfinite(expires_at) and expires_at>verified_at)
);
alter table billing_candidate.family_adult_eligibility enable row level security;
revoke all on billing_candidate.family_adult_eligibility from public,anon,authenticated,service_role;
create view billing_candidate.family_membership_authoritative with (security_invoker=true) as
 select m.family_profile_id as family_id,m.profile_id as account_id,m.id as membership_id,m.role,true as adult_eligible
 from public.family_account_memberships m
 join billing_candidate.family_adult_eligibility a on a.membership_id=m.id and a.account_id=m.profile_id
 where a.expires_at>statement_timestamp() and a.verified_at<=statement_timestamp()
 and exists(select 1 from auth.users u where u.id=m.profile_id and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()));
revoke all on billing_candidate.family_membership_authoritative from public,anon,authenticated,service_role;
create table billing_candidate.family_seats (
 invitation_id uuid primary key default gen_random_uuid(),
 family_id uuid not null,
 purchaser_id uuid not null references public.profiles(id) on delete cascade,
 recipient_id uuid not null references public.profiles(id) on delete cascade,
 purchaser_membership_id uuid not null, recipient_membership_id uuid not null,
 state text not null check(state in ('pending','accepted','revoked')),
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default (clock_timestamp()+interval '7 days'),
 accepted_at timestamptz, revoked_at timestamptz,
 check(purchaser_id<>recipient_id),
 check((state='pending' and accepted_at is null and revoked_at is null)
 or (state='accepted' and accepted_at is not null and revoked_at is null)
 or (state='revoked' and revoked_at is not null))
);
-- One additional seat per paying account, and no duplicate recipient allocation.
create unique index family_seat_purchaser_active on billing_candidate.family_seats(purchaser_id) where state in ('pending','accepted');
create unique index family_seat_recipient_active on billing_candidate.family_seats(recipient_id) where state in ('pending','accepted');
alter table billing_candidate.family_seats enable row level security;
revoke all on billing_candidate.family_seats from public,anon,authenticated,service_role;

-- Consent belongs to the two continuous memberships. End it in the
-- membership change transaction, even if the same ID is reused later.
-- Billing status, temporary account holds and ordinary edits do not do this.
create function billing_candidate.retire_membership_seats()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if (old.id,old.family_profile_id,old.profile_id,old.role) is not distinct from
     (new.id,new.family_profile_id,new.profile_id,new.role) then return null; end if;
 end if;
 update billing_candidate.family_seats s set state='revoked',revoked_at=clock_timestamp()
 where s.state in ('pending','accepted') and s.family_id=old.family_profile_id and
 ((s.purchaser_id=old.profile_id and s.purchaser_membership_id=old.id)
 or (s.recipient_id=old.profile_id and s.recipient_membership_id=old.id));
 return null;
end; $$;
revoke all on function billing_candidate.retire_membership_seats() from public,anon,authenticated,service_role;
create trigger billing_retire_membership_seats
 after delete or update of id,family_profile_id,profile_id,role on public.family_account_memberships
 for each row execute function billing_candidate.retire_membership_seats();

-- Actor IDs below MUST be derived from authenticated sessions by the future
-- trusted server adapter. A client may not supply an arbitrary actor ID.
create function billing_candidate.invite_family_seat(p_actor uuid,p_family uuid,p_recipient uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid; b uuid; new_id uuid;
begin
 if p_actor is null or p_family is null or p_recipient is null or p_actor=p_recipient
 or not billing_candidate.release_enabled() or billing_candidate.resolve_purchaser(p_actor)<>'family' then return null; end if;
 select membership_id into a from billing_candidate.family_membership_authoritative
 where family_id=p_family and account_id=p_actor and role='OWNER' and adult_eligible for share;
 select membership_id into b from billing_candidate.family_membership_authoritative
 where family_id=p_family and account_id=p_recipient and role='ADULT' and adult_eligible for share;
 if a is null or b is null then return null; end if;
 -- Expired pending invitations never grant access and may be replaced.
 update billing_candidate.family_seats set state='revoked',revoked_at=clock_timestamp()
 where state='pending' and expires_at<=clock_timestamp()
 and (purchaser_id=p_actor or recipient_id=p_recipient);
 insert into billing_candidate.family_seats(family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state)
 values(p_family,p_actor,p_recipient,a,b,'pending')
 on conflict do nothing returning invitation_id into new_id;
 return new_id;
end; $$;

create function billing_candidate.accept_family_seat(p_actor uuid,p_invitation uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare s billing_candidate.family_seats%rowtype;
begin
 -- Read the participant IDs first. Lock both memberships before the seat,
 -- in the same order as invitation and departure. Recheck on the final write.
 select * into s from billing_candidate.family_seats
 where invitation_id=p_invitation and recipient_id=p_actor and state='pending'
 and expires_at>clock_timestamp();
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
 where invitation_id=p_invitation and state='pending' and expires_at>clock_timestamp()
 and recipient_id=p_actor and purchaser_id=s.purchaser_id and family_id=s.family_id
 and purchaser_membership_id=s.purchaser_membership_id and recipient_membership_id=s.recipient_membership_id;
 return found;
end; $$;

create function billing_candidate.revoke_family_seat(p_actor uuid,p_invitation uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 update billing_candidate.family_seats set state='revoked',revoked_at=clock_timestamp()
 where invitation_id=p_invitation and (purchaser_id=p_actor or recipient_id=p_actor)
 and state in ('pending','accepted');
 return found;
end; $$;

-- Scope only; no alteration of the recipient's own purchased entitlement,
-- family membership, child records, or church privileges.
create function billing_candidate.resolve_shared_family(p_account uuid)
returns uuid language sql stable security definer set search_path='' as $$
 select s.family_id from billing_candidate.family_seats s
 join billing_candidate.family_membership_authoritative p on p.family_id=s.family_id
 and p.account_id=s.purchaser_id and p.membership_id=s.purchaser_membership_id and p.role='OWNER' and p.adult_eligible
 join billing_candidate.family_membership_authoritative r on r.family_id=s.family_id
 and r.account_id=s.recipient_id and r.membership_id=s.recipient_membership_id and r.role='ADULT' and r.adult_eligible
 where billing_candidate.release_enabled() and s.recipient_id=p_account and s.state='accepted'
 and billing_candidate.resolve_purchaser(s.purchaser_id)='family'
$$;
revoke all on function billing_candidate.invite_family_seat(uuid,uuid,uuid),billing_candidate.accept_family_seat(uuid,uuid),billing_candidate.revoke_family_seat(uuid,uuid),billing_candidate.resolve_shared_family(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.invite_family_seat(uuid,uuid,uuid),billing_candidate.accept_family_seat(uuid,uuid),billing_candidate.revoke_family_seat(uuid,uuid),billing_candidate.resolve_shared_family(uuid) to service_role;
