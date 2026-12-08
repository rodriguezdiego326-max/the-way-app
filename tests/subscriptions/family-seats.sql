-- ISOLATED CANDIDATE ONLY. No production migration or family-data changes.
-- Test-only membership relation models the existing OWNER/ADULT membership.
-- Production must replace this relation with authoritative live membership,
-- including a stable membership incarnation and independent adult eligibility.
create table billing_candidate.family_membership_fixture (
 family_id uuid not null, account_id uuid not null, membership_id uuid not null unique,
 role text not null check(role in ('OWNER','ADULT')),
 adult_eligible boolean not null,
 primary key(family_id,account_id)
);
alter table billing_candidate.family_membership_fixture enable row level security;
revoke all on billing_candidate.family_membership_fixture from public,anon,authenticated,service_role;

create table billing_candidate.family_seats (
 invitation_id uuid primary key default gen_random_uuid(),
 family_id uuid not null, purchaser_id uuid not null, recipient_id uuid not null,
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

-- Actor IDs below MUST be derived from authenticated sessions by the future
-- trusted server adapter. A client may not supply an arbitrary actor ID.
create function billing_candidate.invite_family_seat(p_actor uuid,p_family uuid,p_recipient uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid; b uuid; new_id uuid;
begin
 if p_actor is null or p_family is null or p_recipient is null or p_actor=p_recipient
 or billing_candidate.resolve_purchaser(p_actor)<>'family' then return null; end if;
 select membership_id into a from billing_candidate.family_membership_fixture
 where family_id=p_family and account_id=p_actor and role='OWNER' and adult_eligible for share;
 select membership_id into b from billing_candidate.family_membership_fixture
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
 select * into s from billing_candidate.family_seats
 where invitation_id=p_invitation and recipient_id=p_actor and state='pending'
 and expires_at>clock_timestamp() for update;
 if not found then return false; end if;
 if billing_candidate.resolve_purchaser(s.purchaser_id)<>'family' then return false; end if;
 perform 1 from billing_candidate.family_membership_fixture
 where family_id=s.family_id and account_id=s.purchaser_id and membership_id=s.purchaser_membership_id
 and role='OWNER' and adult_eligible for share;
 if not found then return false; end if;
 perform 1 from billing_candidate.family_membership_fixture
 where family_id=s.family_id and account_id=s.recipient_id and membership_id=s.recipient_membership_id
 and role='ADULT' and adult_eligible for share;
 if not found then return false; end if;
 update billing_candidate.family_seats set state='accepted',accepted_at=clock_timestamp()
 where invitation_id=p_invitation;
 return true;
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
 join billing_candidate.family_membership_fixture p on p.family_id=s.family_id
 and p.account_id=s.purchaser_id and p.membership_id=s.purchaser_membership_id and p.role='OWNER' and p.adult_eligible
 join billing_candidate.family_membership_fixture r on r.family_id=s.family_id
 and r.account_id=s.recipient_id and r.membership_id=s.recipient_membership_id and r.role='ADULT' and r.adult_eligible
 where s.recipient_id=p_account and s.state='accepted'
 and billing_candidate.resolve_purchaser(s.purchaser_id)='family'
$$;
revoke all on function billing_candidate.invite_family_seat(uuid,uuid,uuid),billing_candidate.accept_family_seat(uuid,uuid),billing_candidate.revoke_family_seat(uuid,uuid),billing_candidate.resolve_shared_family(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.invite_family_seat(uuid,uuid,uuid),billing_candidate.accept_family_seat(uuid,uuid),billing_candidate.revoke_family_seat(uuid,uuid),billing_candidate.resolve_shared_family(uuid) to service_role;
