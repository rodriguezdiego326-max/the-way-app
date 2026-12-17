-- SOLAPATH Staging V2, 2026-12-17 06:08:50 UTC. Read-only comparison.
-- Run on an isolated restore before migrations or live connections. Never filter
-- later rows on a restore. A match cannot attest the identity of the project.
begin read only;
set local timezone to 'UTC';
set local datestyle to 'ISO, YMD';

with
claims_input as (select * from billing_candidate.staging_family_sandbox_claims),
events_input as (select * from billing_candidate.staging_family_apple_sandbox_events),
ledger_input as (select version,name,statements from supabase_migrations.schema_migrations),
owner_input as (
  select f.account_id from billing_candidate.staging_sandbox_membership_fixture f
  join auth.users u on u.id=f.account_id and u.deleted_at is null
  where f.singleton and u.created_at <= '2026-12-17 06:08:50Z'
),
fingerprints as (
  select
    (select encode(sha256(convert_to(jsonb_agg(to_jsonb(c) order by transaction_id)::text,'UTF8')),'hex')
       from claims_input c) as claim_hash,
    (select encode(sha256(convert_to(jsonb_agg(to_jsonb(e) order by notification_id)::text,'UTF8')),'hex')
       from events_input e) as event_hash,
    (select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(version,name,statements)
       order by version)::text,'UTF8')),'hex') from ledger_input) as ledger_hash,
    (select encode(sha256(convert_to(prosrc,'UTF8')),'hex') from pg_proc
       where oid='billing_candidate.staging_sandbox_membership_at(uuid,timestamptz)'::regprocedure
         and not prosecdef and provolatile='s') as body_hash
),
probes(label, moment, expected) as (values
  ('before_refund', '2026-12-17 06:03:23Z'::timestamptz, true),
  ('after_refund',  '2026-12-17 06:03:24Z'::timestamptz, false),
  ('snapshot',      '2026-12-17 06:08:50Z'::timestamptz, false),
  ('after_expiry',  '2026-12-17 06:15:55Z'::timestamptz, false),
  ('no_later_sale', '2026-12-17 11:10:00Z'::timestamptz, false)
),
decisions as (
  select p.*, billing_candidate.staging_sandbox_membership_at(o.account_id,p.moment) as plan
  from probes p cross join owner_input o
),
checks(name, ok) as (values
  ('migration_history', (select count(*)=39 and max(version)='20261217015420' from ledger_input)
    and (select ledger_hash='15dd700589bb30e7a5397afa051f3fb47be820e3a4e9f78b65ee0c5c4137e519' from fingerprints)),
  ('membership_body', (select body_hash='939cdcfea568ffd5d3f1e35eb9f63f1ecb9f5b7712d526c312e0786bf8b75fe0' from fingerprints)),
  ('claims', (select count(*)=5 and max(recorded_at)<='2026-12-17 06:08:50Z' from claims_input)
    and (select claim_hash='d76d9b11e3cb7ea0f9fc2e1917ebdbe511d895006d8a2fab1e737df42f9b3e6d' from fingerprints)),
  ('events', (select count(*)=28 and max(received_at)<='2026-12-17 06:08:50Z' from events_input)
    and (select event_hash='db8bf0f7cc295eb353fc9ef3f1de40aec8081b31139477e945ca7f9553e086c5' from fingerprints)),
  ('account_binding', (select count(*)=1 from owner_input)
    and not exists(select from claims_input where account_id is distinct from (select account_id from owner_input))
    and not exists(select from events_input where notification_type is distinct from 'TEST'
      and account_id is distinct from (select account_id from owner_input))),
  ('refund_linkage', (select count(*)=3 and count(*) filter(where e.received_at<c.expires_at)=1
    from events_input e join claims_input c using(account_id,transaction_id,original_transaction_id)
    where e.notification_type='REFUND' and e.revoked_at is not null and e.received_at>=c.recorded_at)),
  ('other_accounts', (select count(*)>=1 and bool_and(
     billing_candidate.staging_sandbox_membership_at(u.id,'2026-12-17 06:08:50Z') is null)
     from auth.users u where u.id is distinct from (select account_id from owner_input)
       and u.created_at <= '2026-12-17 06:08:50Z' and u.deleted_at is null)),
  ('plan_history', (select count(*)=5 and bool_and((
     plan @> jsonb_build_object('familyAccess',expected,'verifiedApplePurchase',true,
       'plan',case when expected then 'family' else 'free' end)
     and (plan->>'evaluatedAt')::timestamptz=moment
     and (not expected or (plan->>'expiresAt')::timestamptz='2026-12-17 06:15:54Z')
     ) is true) from decisions)),
  ('billing_disabled', billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false),
  ('private_access', (select count(*)=2 and bool_and(
    not has_schema_privilege(r.oid,'billing_candidate','USAGE,CREATE')
    and not has_function_privilege(r.oid,'billing_candidate.staging_sandbox_membership_at(uuid,timestamptz)','EXECUTE')
    and not exists(select from pg_class t where t.relnamespace='billing_candidate'::regnamespace
      and t.relkind in ('r','p','v','m','f') and (has_table_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or has_any_column_privilege(r.oid,t.oid,'SELECT,INSERT,UPDATE,REFERENCES'))))
    from pg_roles r where rolname in ('anon','authenticated'))),
  ('queue_inventory', (select count(*)=6 and bool_and(recorded_at='2026-01-01 00:00:00Z'
    and reason in ('review','unbound')) from billing_candidate.notification_review)
    and (select count(*)=3 and bool_and(state='review' and attempts=0 and available_at='2026-01-01 00:00:00Z')
      from billing_candidate.refresh_jobs)
    and not exists(select from billing_candidate.notification_inbox where state in ('leased','queued')
      and not exists(select from billing_candidate.notification_review r
        where r.notification_id=notification_inbox.notification_id))),
  ('outbound_preflight', to_regclass('cron.job') is null and to_regclass('net.http_request_queue') is null),
  ('storage_metadata_empty', not exists(select from storage.objects))
)
select count(*) as checks, bool_and(ok is true) as matches_expected_snapshot,
  coalesce(array_agg(name order by name) filter(where ok is not true),array[]::text[]) as failures,
  (select jsonb_object_agg(label,plan->>'plan') from decisions) as observed_plans
from checks;

rollback;
