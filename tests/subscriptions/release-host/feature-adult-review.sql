-- Isolated candidate: independent feature enforcement switch, default OFF.
-- Preserve existing permissive resource policies and SELECT/UPDATE/DELETE.
create table billing_candidate.feature_enforcement_config(
 singleton boolean primary key check(singleton), enabled boolean not null default false
);
insert into billing_candidate.feature_enforcement_config values(true,false);
alter table billing_candidate.feature_enforcement_config enable row level security;
revoke all on billing_candidate.feature_enforcement_config from public,anon,authenticated,service_role;

-- Caller identity comes from auth.uid(), not a supplied account. Membership
-- remains mandatory even for APP_OWNER. No direct billing schema grants.
create function private.billing_can_create_family_content(p_family uuid)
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
 -- Require the same second factor as Ask for the owner exception.
 -- Ordinary paid and shared access still use their own entitlement checks.
 return (coalesce(auth.jwt()->>'aal'='aal2',false) and coalesce(public.get_app_admin_role()='APP_OWNER',false))
 or billing_candidate.resolve_purchaser(actor)='family'
 or billing_candidate.resolve_shared_family(actor)=p_family;
end; $$;
revoke all on function private.billing_can_create_family_content(uuid) from public,anon,authenticated,service_role;
grant execute on function private.billing_can_create_family_content(uuid) to authenticated;
-- Restrictive INSERT policies AND the existing household policy. Existing
-- content, prayer, privacy exports and deletes are deliberately not gated.
create policy billing_family_new_child on public.family_members as restrictive for insert to authenticated
 with check(private.billing_can_create_family_content(family_profile_id));
create policy billing_family_new_walk on public.family_walks as restrictive for insert to authenticated
 with check(private.billing_can_create_family_content(family_profile_id));
-- Progress upserts and reading existing catechism content are not paywalled:
-- existing rows must remain usable after downgrade. New advanced content
-- generation requires its own explicit server endpoint, not a blanket policy.

-- Adult eligibility: voluntary request; no DOB, ID scans, free text or
-- client-declared eligibility. A real independent evidence check is required
-- before the App Owner can attest. Review is MFA-protected and audited.
create table billing_candidate.adult_review_requests(
 membership_id uuid primary key references public.family_account_memberships(id) on delete cascade,
 account_id uuid not null references public.profiles(id) on delete cascade,
 requested_at timestamptz not null default clock_timestamp(),
 state text not null default 'pending' check(state in ('pending','approved','declined','withdrawn')),
 reviewed_at timestamptz,
 reviewer_id uuid references public.profiles(id) on delete set null,
 check((state='pending' and reviewed_at is null) or state<>'pending')
);
create table billing_candidate.adult_review_audit(
 event_id uuid primary key default gen_random_uuid(),
 membership_id uuid not null references public.family_account_memberships(id) on delete cascade,
 account_id uuid not null references public.profiles(id) on delete cascade,
 reviewer_id uuid references public.profiles(id) on delete set null,
 action text not null check(action in ('approved','declined','revoked')),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table billing_candidate.adult_review_requests enable row level security;
alter table billing_candidate.adult_review_audit enable row level security;
revoke all on billing_candidate.adult_review_requests,billing_candidate.adult_review_audit from public,anon,authenticated,service_role;

create function private.billing_require_active_actor()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); sid text:=auth.jwt()->>'session_id';
begin
 if actor is null or sid is null or sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then raise exception 'active_session_required' using errcode='42501'; end if;
 if not billing_candidate.check_active_session(actor,sid::uuid) then raise exception 'active_session_required' using errcode='42501'; end if;
 return actor;
end; $$;
revoke all on function private.billing_require_active_actor() from public,anon,authenticated,service_role;

create function private.billing_request_adult_review(p_membership uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.billing_require_active_actor();
begin
 if not exists(select 1 from public.family_account_memberships m where m.id=p_membership and m.profile_id=actor) then return false; end if;
 insert into billing_candidate.adult_review_requests as r(membership_id,account_id) values(p_membership,actor)
 on conflict(membership_id) do update set state='pending',requested_at=clock_timestamp(),reviewed_at=null,reviewer_id=null
 where r.account_id=actor and r.requested_at<=clock_timestamp()-interval '24 hours'
 and (r.state in ('declined','withdrawn') or (r.state='approved' and not exists(select 1 from billing_candidate.family_adult_eligibility a where a.membership_id=r.membership_id and a.account_id=actor and a.expires_at>clock_timestamp())));
 return found or exists(select 1 from billing_candidate.adult_review_requests r where r.membership_id=p_membership and r.account_id=actor and r.state='pending');
end; $$;
create function private.billing_review_adult(p_membership uuid,p_decision text,p_independent_check boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.billing_require_active_actor(); req billing_candidate.adult_review_requests%rowtype;
begin
 perform private.require_app_owner();
 if p_decision is null or p_decision not in ('approved','declined','revoked') then return false; end if;
 if p_decision='approved' and p_independent_check is distinct from true then return false; end if;
 select * into req from billing_candidate.adult_review_requests r where r.membership_id=p_membership for update;
 if not found or req.account_id=actor then return false; end if; -- no self-approval
 if p_decision='revoked' then
  if req.state<>'approved' then return false; end if;
  delete from billing_candidate.family_adult_eligibility a where a.membership_id=p_membership and a.account_id=req.account_id;
  -- Explicit eligibility withdrawal/revocation also terminates associated seat consent.
  update billing_candidate.family_seats s set state='revoked',revoked_at=clock_timestamp()
  where s.state in ('pending','accepted') and ((s.purchaser_membership_id=p_membership and s.purchaser_id=req.account_id)
   or (s.recipient_membership_id=p_membership and s.recipient_id=req.account_id));
 else
  if req.state<>'pending' or not exists(select 1 from public.family_account_memberships m where m.id=p_membership and m.profile_id=req.account_id) then return false; end if;
  if p_decision='approved' then
   insert into billing_candidate.family_adult_eligibility as a(membership_id,account_id,expires_at)
   values(p_membership,req.account_id,clock_timestamp()+interval '365 days')
   on conflict(membership_id) do update set account_id=excluded.account_id,verified_at=clock_timestamp(),expires_at=excluded.expires_at;
  end if;
 end if;
 update billing_candidate.adult_review_requests set state=case when p_decision='revoked' then 'declined' else p_decision end,reviewed_at=clock_timestamp(),reviewer_id=actor where membership_id=p_membership;
 insert into billing_candidate.adult_review_audit(membership_id,account_id,reviewer_id,action) values(p_membership,req.account_id,actor,p_decision);
 return true;
end; $$;
create function private.billing_withdraw_adult_review(p_membership uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.billing_require_active_actor();
begin
 update billing_candidate.adult_review_requests set state='withdrawn',reviewed_at=clock_timestamp(),reviewer_id=null
 where membership_id=p_membership and account_id=actor and state in ('pending','approved');
 if not found then return false; end if;
 delete from billing_candidate.family_adult_eligibility a where a.membership_id=p_membership and a.account_id=actor;
 -- Explicit eligibility withdrawal/revocation also terminates associated seat consent.
 update billing_candidate.family_seats s set state='revoked',revoked_at=clock_timestamp()
 where s.state in ('pending','accepted') and ((s.purchaser_membership_id=p_membership and s.purchaser_id=actor)
  or (s.recipient_membership_id=p_membership and s.recipient_id=actor));
 return true;
end; $$;
-- Private functions intentionally require verified actor and active session.
-- Public invoker wrappers preserve the existing private-schema security pattern.
create function public.request_family_adult_review(p_membership uuid) returns boolean language sql security invoker set search_path='' as $$ select private.billing_request_adult_review(p_membership) $$;
create function public.review_family_adult_eligibility(p_membership uuid,p_decision text,p_independent_check boolean) returns boolean language sql security invoker set search_path='' as $$ select private.billing_review_adult(p_membership,p_decision,p_independent_check) $$;
create function public.withdraw_family_adult_review(p_membership uuid) returns boolean language sql security invoker set search_path='' as $$ select private.billing_withdraw_adult_review(p_membership) $$;
revoke all on function private.billing_request_adult_review(uuid),private.billing_review_adult(uuid,text,boolean),private.billing_withdraw_adult_review(uuid),public.request_family_adult_review(uuid),public.review_family_adult_eligibility(uuid,text,boolean),public.withdraw_family_adult_review(uuid) from public,anon,authenticated,service_role;
grant execute on function private.billing_request_adult_review(uuid),private.billing_review_adult(uuid,text,boolean),private.billing_withdraw_adult_review(uuid),public.request_family_adult_review(uuid),public.review_family_adult_eligibility(uuid,text,boolean),public.withdraw_family_adult_review(uuid) to authenticated;

-- A member can discover only their own review, and the MFA-protected App
-- Owner can list pending reviews without collecting documents or birth dates.
create function private.billing_my_adult_review()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=private.billing_require_active_actor();
begin
 return (select jsonb_build_object('membership_id',m.id,'state',case
 when r.state='approved' and not exists(select 1 from billing_candidate.family_adult_eligibility a where a.membership_id=m.id and a.account_id=actor and a.expires_at>statement_timestamp()) then 'expired'
 else coalesce(r.state,'not_requested') end)
 from public.family_account_memberships m left join billing_candidate.adult_review_requests r on r.membership_id=m.id and r.account_id=actor where m.profile_id=actor);
end; $$;
create function private.billing_pending_adult_reviews()
returns table(membership_id uuid,account_id uuid,requested_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.billing_require_active_actor(); perform private.require_app_owner();
 return query select r.membership_id,r.account_id,r.requested_at from billing_candidate.adult_review_requests r
 join public.family_account_memberships m on m.id=r.membership_id and m.profile_id=r.account_id
 where r.state='pending' and r.account_id<>auth.uid() order by r.requested_at limit 100;
end; $$;
create function public.get_my_family_adult_review() returns jsonb language sql stable security invoker set search_path='' as $$ select private.billing_my_adult_review() $$;
create function public.list_pending_family_adult_reviews() returns table(membership_id uuid,account_id uuid,requested_at timestamptz) language sql stable security invoker set search_path='' as $$ select * from private.billing_pending_adult_reviews() $$;
revoke all on function private.billing_my_adult_review(),private.billing_pending_adult_reviews(),public.get_my_family_adult_review(),public.list_pending_family_adult_reviews() from public,anon,authenticated,service_role;
grant execute on function private.billing_my_adult_review(),private.billing_pending_adult_reviews(),public.get_my_family_adult_review(),public.list_pending_family_adult_reviews() to authenticated;
