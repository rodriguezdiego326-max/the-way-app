-- REVIEW CANDIDATE ONLY. Install only in Staging V2 following separate scope approval.
-- Private, separate diagnostic data; never write production entitlement tables.
create schema solapath_sandbox_family_qual;
revoke all on schema solapath_sandbox_family_qual from public,anon,authenticated,service_role;
create table solapath_sandbox_family_qual.scope (
 run_id uuid primary key,
 marker text not null check(marker='sandbox-family-qual-'||run_id::text),
 owner_id uuid not null,adult_id uuid not null check(owner_id<>adult_id),
 owner_email text not null check(owner_email='sandbox-family-'||run_id::text||'-owner@example.invalid'),
 adult_email text not null check(adult_email='sandbox-family-'||run_id::text||'-adult@example.invalid'),
 owner_created timestamptz not null,adult_created timestamptz not null,
 owner_session uuid not null,adult_session uuid not null check(owner_session<>adult_session),
 family_id uuid not null,owner_membership uuid not null,adult_membership uuid not null check(owner_membership<>adult_membership),
 issued_at timestamptz not null,expires_at timestamptz not null,
 state text not null default 'prepared' check(state in ('prepared','active','closed')),
 checkout_opens timestamptz,checkout_closes timestamptz,checkout_attempted timestamptz,
 verification_attempts integer not null default 0 check(verification_attempts between 0 and 12),
 original_id text unique check(original_id ~ '^[0-9]{1,30}$'),
 seat_state text not null default 'none' check(seat_state in ('none','pending','accepted','revoked')),
 owner_review_at timestamptz,adult_review_at timestamptz,
 check(expires_at>issued_at and expires_at<=issued_at+interval '2 hours'),
 check(owner_created<=issued_at and owner_created>=issued_at-interval '24 hours'
 and adult_created<=issued_at and adult_created>=issued_at-interval '24 hours'),
 check((checkout_opens is null and checkout_closes is null and checkout_attempted is null)
 or (checkout_opens is not null and checkout_closes is not null and checkout_opens>=issued_at and checkout_closes>checkout_opens and checkout_closes<=expires_at
 and checkout_closes<=checkout_opens+interval '10 minutes'
 and (checkout_attempted is null or checkout_attempted>=checkout_opens and checkout_attempted<checkout_closes))),
 check((seat_state='none' and owner_review_at is null and adult_review_at is null)
 or (seat_state<>'none' and owner_review_at is not null and adult_review_at is not null))
);
create table solapath_sandbox_family_qual.receipt (
 run_id uuid not null references solapath_sandbox_family_qual.scope(run_id),
 transaction_id text primary key check(transaction_id ~ '^[0-9]{1,30}$'),
 original_id text not null check(original_id ~ '^[0-9]{1,30}$'),
 purchased_at timestamptz not null,expires_at timestamptz not null,signed_at timestamptz not null,
 invalidated boolean not null,recorded_at timestamptz not null default clock_timestamp(),
 check(expires_at>purchased_at and signed_at>=purchased_at),
 unique(run_id,purchased_at)
);
alter table solapath_sandbox_family_qual.scope enable row level security;
alter table solapath_sandbox_family_qual.receipt enable row level security;
revoke all on all tables in schema solapath_sandbox_family_qual from public,anon,authenticated,service_role;

-- Trusted server invokes this private SECURITY INVOKER function with identity from
-- Auth getUser and session from that exact verified token. Client cannot call DB.
-- One run lock serializes checkout lease, claim, invite, acceptance and revocation.
create function solapath_sandbox_family_qual.dispatch(p_run uuid,p_account uuid,p_session uuid,p_action text,p_proof jsonb default null)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 s solapath_sandbox_family_qual.scope%rowtype;
 latest solapath_sandbox_family_qual.receipt%rowtype;
 prior solapath_sandbox_family_qual.receipt%rowtype;
 item solapath_sandbox_family_qual.receipt%rowtype;
 moment timestamptz;
 owner_actor boolean; paid boolean:=false; eligible boolean:=false;
 orv timestamptz; arv timestamptz;
 result text:='available'; checkout_allowed boolean:=false; leased boolean:=false;
 effective_seat text; tier text:='free'; plan text:='free'; until_at timestamptz;
begin
 if p_action is null or p_action not in ('status','authorize_claim','begin_checkout','claim','invite','accept','revoke')
 or (p_action='claim' and p_proof is null) or (p_action<>'claim' and p_proof is not null)
 then return jsonb_build_object('status','rejected');end if;
 select * into s from solapath_sandbox_family_qual.scope where run_id=p_run for update;
 if not found then return jsonb_build_object('status','denied'); end if;
 moment:=clock_timestamp();
 if s.state<>'active' or moment<s.issued_at or moment>=s.expires_at
 or p_account is null or p_session is null or p_account not in(s.owner_id,s.adult_id)
 or public.billing_release_enabled() is distinct from false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
 or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
 or exists(select from billing_candidate.customer_sandbox_window)
 then return jsonb_build_object('status','denied'); end if;
 owner_actor:=p_account=s.owner_id;
 -- Both actors must remain the exact freshly provisioned identities. The
 -- other actor need not be signed in simultaneously; its ownership and
 -- reviewed membership must still be live.
 if (select count(*) from auth.users u join public.profiles p on p.id=u.id
 where u.raw_app_meta_data->>'solapath_fixture'=s.marker and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=moment)
 and ((u.id=s.owner_id and u.email=s.owner_email and u.created_at=s.owner_created)
 or (u.id=s.adult_id and u.email=s.adult_email and u.created_at=s.adult_created)))<>2
 or exists(select from account_closure.pending_auth where account_id in(s.owner_id,s.adult_id))
 or exists(select from account_closure.in_flight where account_id in(s.owner_id,s.adult_id) and expires_at>moment)
 then return jsonb_build_object('status','denied');end if;
 if p_session is distinct from (case when owner_actor then s.owner_session else s.adult_session end)
 or not exists(select from auth.users u where u.id=p_account
 and u.raw_app_meta_data->>'solapath_fixture'=s.marker
 and u.email=case when owner_actor then s.owner_email else s.adult_email end
 and u.created_at=case when owner_actor then s.owner_created else s.adult_created end)
 or billing_candidate.check_active_session(p_account,p_session) is distinct from true
 then return jsonb_build_object('status','denied'); end if;
 -- Both exact memberships and independent current review records are required.
 select e.verified_at into orv from billing_candidate.family_membership_authoritative m
 join billing_candidate.family_adult_eligibility e on e.membership_id=m.membership_id and e.account_id=m.account_id
 where m.family_id=s.family_id and m.account_id=s.owner_id and m.membership_id=s.owner_membership and m.role='OWNER' and m.adult_eligible;
 select e.verified_at into arv from billing_candidate.family_membership_authoritative m
 join billing_candidate.family_adult_eligibility e on e.membership_id=m.membership_id and e.account_id=m.account_id
 where m.family_id=s.family_id and m.account_id=s.adult_id and m.membership_id=s.adult_membership and m.role='ADULT' and m.adult_eligible;
 eligible:=orv is not null and arv is not null;
 -- Re-approval cannot resurrect a previous seat even if the revoked interval
 -- was never observed by the phone.
 if s.seat_state in ('pending','accepted') and (not eligible or s.owner_review_at is distinct from orv or s.adult_review_at is distinct from arv) then
   update solapath_sandbox_family_qual.scope set seat_state='revoked' where run_id=p_run returning * into s;
 end if;
 if p_action in ('claim','authorize_claim','begin_checkout','invite','revoke') and not owner_actor
 or p_action='accept' and owner_actor then return jsonb_build_object('status','denied');end if;
 if p_action in ('begin_checkout','authorize_claim','claim','invite','accept') and not eligible then return jsonb_build_object('status','denied');end if;

 checkout_allowed:=owner_actor and eligible and s.checkout_attempted is null and s.original_id is null
 and coalesce(moment>=s.checkout_opens and moment<s.checkout_closes,false);
 if p_action='begin_checkout' then
  if not checkout_allowed then return jsonb_build_object('status','denied');end if;
  update solapath_sandbox_family_qual.scope set checkout_attempted=moment where run_id=p_run returning * into s;
  result:='checkout_leased';leased:=true;checkout_allowed:=false;
 elsif p_action='authorize_claim' then
  -- Expensive signature verification is allowed only once a checkout lease
  -- exists. The atomic claim rechecks the scope and all gates afterward.
  if s.checkout_attempted is null or s.verification_attempts>=12 then return jsonb_build_object('status','denied');end if;
  update solapath_sandbox_family_qual.scope set verification_attempts=verification_attempts+1 where run_id=p_run returning * into s;
 elsif p_action='claim' then
  if s.checkout_attempted is null or s.verification_attempts=0 or jsonb_typeof(p_proof) is distinct from 'object'
   or (select count(*) from jsonb_object_keys(p_proof))<>10
   or p_proof->>'environment' is distinct from 'Sandbox'
   or p_proof->>'bundleId' is distinct from 'com.rfgforge.solapath.staging'
   or p_proof->>'product' is distinct from 'com.rfgforge.solapath.staging.family.monthly'
   or p_proof->>'account' is distinct from p_account::text
   or jsonb_typeof(p_proof->'invalidated') is distinct from 'boolean'
   or coalesce(p_proof->>'original','') !~ '^[0-9]{1,30}$'
   or coalesce(p_proof->>'transaction','') !~ '^[0-9]{1,30}$'
   or coalesce(p_proof->>'purchased','') !~ '^\d{4}-\d{2}-\d{2}T'
   or coalesce(p_proof->>'expires','') !~ '^\d{4}-\d{2}-\d{2}T'
   or coalesce(p_proof->>'signed','') !~ '^\d{4}-\d{2}-\d{2}T'
  then return jsonb_build_object('status','rejected');end if;
  begin
   item.run_id:=p_run;item.original_id:=p_proof->>'original';item.transaction_id:=p_proof->>'transaction';
   item.purchased_at:=(p_proof->>'purchased')::timestamptz;item.expires_at:=(p_proof->>'expires')::timestamptz;item.signed_at:=(p_proof->>'signed')::timestamptz;item.invalidated:=(p_proof->>'invalidated')::boolean;
  exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then return jsonb_build_object('status','rejected');end;
  if item.purchased_at>moment or item.expires_at<=item.purchased_at or item.signed_at<item.purchased_at or item.signed_at>moment+interval '60 seconds'
  or item.expires_at>item.purchased_at+interval '1 year' then return jsonb_build_object('status','rejected');end if;
  if s.original_id is not null and s.original_id<>item.original_id then return jsonb_build_object('status','conflict');end if;
  -- Do not attach a previously observed lineage or transaction in any other ledger.
  if exists(select from billing_candidate.customer_sandbox_receipts r where r.original_id=item.original_id or r.transaction_id=item.transaction_id)
  or exists(select from billing_candidate.staging_family_sandbox_claims r where r.original_transaction_id=item.original_id or r.transaction_id=item.transaction_id)
  or exists(select from billing_candidate.lineages r where r.original_transaction_id=item.original_id)
  or exists(select from billing_candidate.transaction_owners r where r.transaction_id=item.transaction_id)
  or exists(select from solapath_sandbox_family_qual.scope o where o.run_id<>p_run and o.original_id=item.original_id)
  then return jsonb_build_object('status','conflict');end if;
  select * into prior from solapath_sandbox_family_qual.receipt where transaction_id=item.transaction_id;
  if found then
   if (prior.run_id,prior.original_id,prior.purchased_at,prior.expires_at) is distinct from (item.run_id,item.original_id,item.purchased_at,item.expires_at)
   then return jsonb_build_object('status','conflict');end if;
   -- Terminal receipt evidence is monotonic. Replaying non-revoked data cannot restore access.
   if item.invalidated and not prior.invalidated then
    update solapath_sandbox_family_qual.receipt set invalidated=true,signed_at=greatest(signed_at,item.signed_at) where transaction_id=item.transaction_id;
   end if;
   result:='already_recorded';
  else
   if s.original_id is null then
    if item.invalidated or item.expires_at<=moment or item.purchased_at<greatest(s.checkout_opens,s.checkout_attempted-interval '60 seconds')
     or item.purchased_at>=s.checkout_closes then return jsonb_build_object('status','rejected');end if;
    update solapath_sandbox_family_qual.scope set original_id=item.original_id where run_id=p_run returning * into s;
   else
    select * into latest from solapath_sandbox_family_qual.receipt where run_id=p_run order by purchased_at desc limit 1;
    -- Only the same lineage, a current unrevoked contiguous renewal; no gap inference.
    if not found or latest.invalidated or item.invalidated or item.purchased_at<>latest.expires_at or item.expires_at<=moment
     or exists(select from billing_candidate.staging_family_apple_sandbox_events n where n.account_id=s.owner_id and n.original_transaction_id=item.original_id and n.notification_type in ('REFUND','REVOKE') and (n.transaction_id=latest.transaction_id or n.transaction_id=item.transaction_id))
    then return jsonb_build_object('status','rejected');end if;
   end if;
   insert into solapath_sandbox_family_qual.receipt (run_id,transaction_id,original_id,purchased_at,expires_at,signed_at,invalidated)
    values(p_run,item.transaction_id,item.original_id,item.purchased_at,item.expires_at,item.signed_at,item.invalidated);
   result:='recorded';
  end if;
 end if;
 -- A notification is never a receipt. Terminal notice can only deny the
 -- current paid period. Do not infer new paid time from a notice or old proof.
 select * into latest from solapath_sandbox_family_qual.receipt where run_id=p_run order by purchased_at desc limit 1;
 paid:=found and not latest.invalidated and latest.expires_at>moment
 and not exists(select from billing_candidate.staging_family_apple_sandbox_events n where n.account_id=s.owner_id and n.original_transaction_id=latest.original_id
 and n.transaction_id=latest.transaction_id and n.notification_type in ('REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'));
 if p_action='invite' then
  if not paid or s.seat_state<>'none' then return jsonb_build_object('status','denied');end if;
  update solapath_sandbox_family_qual.scope set seat_state='pending',owner_review_at=orv,adult_review_at=arv where run_id=p_run returning * into s;result:='invited';
 elsif p_action='accept' then
  if not paid or s.seat_state<>'pending' then return jsonb_build_object('status','denied');end if;
  update solapath_sandbox_family_qual.scope set seat_state='accepted' where run_id=p_run returning * into s;result:='accepted';
 elsif p_action='revoke' then
  if s.seat_state not in ('pending','accepted') then return jsonb_build_object('status','denied');end if;
  update solapath_sandbox_family_qual.scope set seat_state='revoked' where run_id=p_run returning * into s;result:='revoked';
 end if;
 effective_seat:=case when s.seat_state='accepted' and (not paid or not eligible) then 'inactive' else s.seat_state end;
 if paid and eligible then
  if owner_actor then plan:='family';tier:='family';until_at:=least(latest.expires_at,s.expires_at);
  elsif s.seat_state='accepted' then tier:='personal_plus';until_at:=least(latest.expires_at,s.expires_at);end if;
 end if;
 return jsonb_build_object('status',result,'environment','Sandbox','bundleId','com.rfgforge.solapath.staging','productId','com.rfgforge.solapath.staging.family.monthly',
  'grantsAccess',false,'sandboxPlan',plan,'sandboxFeatureTier',tier,'testSeat',effective_seat,'checkoutEnabled',checkout_allowed,
  'checkoutAuthorized',leased,'expiresAt',until_at,'evaluatedAt',moment,
  'transactionId',case when p_action='claim' then item.transaction_id else null end,
  'runId',s.run_id,'accountId',p_account,'scopeExpiresAt',s.expires_at,
  'checkoutClosesAt',case when (leased or checkout_allowed) then s.checkout_closes else null end);
 -- Concurrent cross-run conflict must roll back any partial scope update.
 exception when unique_violation then return jsonb_build_object('status','conflict');
end;
$fn$;
revoke all on function solapath_sandbox_family_qual.dispatch(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
