-- Replay against a retained Staging Sandbox purchase. All synthetic event writes roll back.
begin;
do $tests$
declare
  demo constant uuid := '38bd8279-0a13-462b-9563-45d5c830ea5d';
  test_time constant timestamptz := '2026-12-17 01:10:30+00';
  verified_claim billing_candidate.staging_family_sandbox_claims%rowtype;
  current_plan jsonb;
begin
  select * into strict verified_claim from billing_candidate.staging_family_sandbox_claims
  where account_id = demo and purchased_at = '2026-12-17 01:09:15+00'::timestamptz;
  current_plan := billing_candidate.staging_sandbox_membership_at(demo, test_time);
  if current_plan ->> 'familyAccess' is distinct from 'true' then
    raise exception 'Expected signed control period to be active';
  end if;
  insert into billing_candidate.staging_family_apple_sandbox_events
    (notification_id,payload_hash,notification_type,signed_at,received_at,account_id,
     original_transaction_id,transaction_id,expires_at,revoked_at)
  values ('35300000-0000-4000-8000-000000000354',repeat('b',64),'REVOKE',
    test_time,test_time,demo,repeat('8',30),repeat('9',30),verified_claim.expires_at,test_time);
  current_plan := billing_candidate.staging_sandbox_membership_at(demo, test_time);
  if current_plan ->> 'familyAccess' is distinct from 'true' then
    raise exception 'A different transaction affected the active entitlement';
  end if;
  update billing_candidate.staging_family_apple_sandbox_events
  set original_transaction_id=verified_claim.original_transaction_id, transaction_id=verified_claim.transaction_id
  where notification_id='35300000-0000-4000-8000-000000000354';
  current_plan := billing_candidate.staging_sandbox_membership_at(demo, test_time);
  if current_plan ->> 'familyAccess' is distinct from 'false' or current_plan ->> 'renewalCheckUntil' is not null then
    raise exception 'The matching revocation did not remove access';
  end if;
  update billing_candidate.staging_family_apple_sandbox_events
  set notification_type='REFUND'
  where notification_id='35300000-0000-4000-8000-000000000354';
  current_plan := billing_candidate.staging_sandbox_membership_at(demo, test_time);
  if current_plan ->> 'plan' is distinct from 'free' or current_plan ->> 'familyAccess' is distinct from 'false'
      or current_plan ->> 'renewalCheckUntil' is not null then
    raise exception 'The matching refund did not remove access';
  end if;
end
$tests$;
rollback;
select 'matching_refund_and_revocation_removed_access_replayed_under_rollback' as result;
