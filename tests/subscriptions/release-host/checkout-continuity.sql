-- Staging V2 only. Compare two complete snapshots. Investigate concurrent events
-- separately. Only digests and aggregate decisions leave the transaction.
begin read only;
set local timezone to 'UTC';
set local datestyle to 'ISO, YMD';
with owner as (
 select f.account_id from billing_candidate.staging_sandbox_membership_fixture f
 join auth.users u on u.id=f.account_id and u.deleted_at is null where f.singleton
), probes(label, at_time, expected) as (values
 ('active','2026-12-17 05:32:00Z'::timestamptz,'family'),
 ('expired','2026-12-17 05:34:00Z','free'),
 ('before_refund','2026-12-17 06:03:23Z','family'),
 ('after_refund','2026-12-17 06:03:24Z','free'),
 ('repurchased','2026-12-17 11:10:00Z','family'),
 ('renewed','2026-12-17 12:40:00Z','family')
), decisions as (
 select p.*, billing_candidate.staging_sandbox_membership_at(o.account_id,at_time) as status
 from owner o cross join probes p
), inventory as (
 select 'claims' k,to_jsonb(c) v from billing_candidate.staging_family_sandbox_claims c
 union all select 'events',to_jsonb(e) from billing_candidate.staging_family_apple_sandbox_events e
 union all select 'refresh',to_jsonb(j) from billing_candidate.refresh_jobs j
 union all select 'review',to_jsonb(r) from billing_candidate.notification_review r
 union all select 'inbox',to_jsonb(i) from billing_candidate.notification_inbox i
 union all select 'ledger',to_jsonb(l) from billing_candidate.observations l
 union all select 'fixture',to_jsonb(f) from billing_candidate.staging_sandbox_membership_fixture f
), summary as (
 select k,count(*) n,encode(sha256(convert_to(jsonb_agg(v order by v)::text,'UTF8')),'hex') digest
 from inventory group by k
)
select now() checked_at,
 (select jsonb_object_agg(k,jsonb_build_array(n,digest)) from summary) as snapshot,
 (select count(*)=6 and bool_and((status @> jsonb_build_object('plan',expected,
   'familyAccess',expected='family','verifiedApplePurchase',true)
   and (status->>'evaluatedAt')::timestamptz=at_time) is true) from decisions) as lifecycle_ok,
 (select jsonb_object_agg(label,status->>'plan') from decisions) plans,
 (select count(*) from auth.users u cross join owner o where u.id<>o.account_id and u.deleted_at is null) as others,
 not exists(select from auth.users u cross join owner o cross join probes p where u.id<>o.account_id
   and u.deleted_at is null and billing_candidate.staging_sandbox_membership_at(u.id,p.at_time) is not null) as isolated,
 (billing_candidate.release_enabled() is false
 and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
 and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
 and (select enabled from billing_candidate.grace_config where singleton) is false) as locked;
rollback;
