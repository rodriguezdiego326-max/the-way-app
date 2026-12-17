// Emits one read-only Staging V2 simulation on stdout. Never run this on a clone.
// The restore comparison itself must use the complete, unmodified SQL file.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const digest = text => createHash('sha256').update(text).digest('hex');
const original = read('staging-restore-20261217.sql');
const alert = read('staging-subscription-alert.sql');
const preset = process.argv[2] || 'snapshot';

// Reviewed SQL-only body from Staging migration 20261217015420. No dynamic SQL.
const body = `
  with fixture as (
    select f.*
    from billing_candidate.staging_sandbox_membership_fixture f
    where f.singleton and f.account_id=p_account and f.expires_at is not null
      and billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
      and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
  ), claims as (
    select c.transaction_id, c.original_transaction_id, c.expires_at
    from billing_candidate.staging_family_sandbox_claims c
    join fixture f on f.account_id = c.account_id
    where c.recorded_at <= p_at
  ), events as (
    select e.original_transaction_id, e.transaction_id, e.notification_type, e.expires_at, e.revoked_at
    from billing_candidate.staging_family_apple_sandbox_events e
    join fixture f on f.account_id = e.account_id
    where e.received_at <= p_at
  ), grants as (
    select transaction_id, original_transaction_id, expires_at from claims
    union
    select e.transaction_id, e.original_transaction_id, e.expires_at
    from events e
    where e.notification_type = 'DID_RENEW' and e.revoked_at is null
      and exists (select 1 from claims c where c.original_transaction_id = e.original_transaction_id)
  ), signed_plan as (
    select max(g.expires_at) as usable_until
    from grants g where not exists (
      select 1 from events e where e.transaction_id = g.transaction_id
        and (e.revoked_at is not null or e.notification_type in ('REFUND','REVOKE'))
    )
  ), decision as (
    select fixture.*,
      case when exists (select 1 from claims)
        then coalesce(signed_plan.usable_until, p_at)
        else fixture.expires_at end as effective_expiry,
      exists (select 1 from claims) as verified_apple
    from fixture cross join signed_plan
  ), latest_period as (
    select transaction_id, original_transaction_id, expires_at
    from grants order by expires_at desc nulls last, transaction_id desc limit 1
  ), renewal_check as (
    select latest.expires_at + interval '30 seconds' as check_until
    from latest_period latest cross join decision d
    where latest.expires_at = d.effective_expiry
      and p_at >= latest.expires_at and p_at < latest.expires_at + interval '30 seconds'
      and not exists (
        select 1 from events e
        where e.original_transaction_id = latest.original_transaction_id
          and (e.transaction_id = latest.transaction_id or e.expires_at >= latest.expires_at)
          and (e.revoked_at is not null or e.notification_type in
            ('EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','REFUND','REVOKE'))
      )
  )
  select pg_catalog.jsonb_build_object(
    'plan', case when effective_expiry > p_at then 'family' else 'free' end,
    'familyAccess', effective_expiry > p_at,
    'expiresAt', effective_expiry, 'evaluatedAt', p_at,
    'verifiedApplePurchase', verified_apple,
    'renewalCheckUntil', (select check_until from renewal_check),
    'deviceTestAvailable', coalesce(not verified_apple and device_test_until > p_at
      and device_started_at is null and device_credentials_at is not null,false)
  )
  from decision
`;
assert.equal(digest(body), '939cdcfea568ffd5d3f1e35eb9f63f1ecb9f5b7712d526c312e0786bf8b75fe0');
const replace = (s, a, b) => {
  assert.equal(s.split(a).length, 2, 'Expected a unique anchor: ' + a);
  return s.replace(a, () => b);
};
function replay() {
  const cutoff = "'2026-12-17 06:08:50Z'";
  const scope = (table, filter) => '(' + 'select * from billing_candidate.' + table + ' where ' + filter + ')';
  const claims = 'staging_family_sandbox_claims';
  const events = 'staging_family_apple_sandbox_events';
  let sql = replace(original, '(select * from billing_candidate.' + claims + ')',
    scope(claims, 'recorded_at <= ' + cutoff));
  sql = replace(sql, '(select * from billing_candidate.' + events + ')',
    scope(events, 'received_at <= ' + cutoff));
  sql = replace(sql, 'schema_migrations)', "schema_migrations where version <= '20261217015420')");
  const start = sql.indexOf('(select encode(sha256(convert_to(prosrc');
  const end = sql.indexOf(' as body_hash', start);
  assert.ok(start > 0 && end > start);
  sql = sql.slice(0,start) + "(select encode(sha256(convert_to(split_part(statements[1],'$function$',2),'UTF8')),'hex') from ledger_input where version='20261217015420')" + sql.slice(end);
  const history = (account, time) => '(' + body
    .replace('billing_candidate.' + claims, 'claims_input')
    .replace('billing_candidate.' + events, 'events_input')
    .replaceAll('p_account', account).replaceAll('p_at', time) + ')';
  sql = replace(sql, 'billing_candidate.staging_sandbox_membership_at(o.account_id,p.moment)', history('o.account_id', 'p.moment'));
  sql = replace(sql, "billing_candidate.staging_sandbox_membership_at(u.id,'2026-12-17 06:08:50Z')", history('u.id',cutoff + '::timestamptz'));
  sql = sql.replace('matches_expected_snapshot','simulation_matches');
  switch (preset) {
    case 'snapshot': return sql;
    // Hold the plan constant to prove that provenance checks stand on their own.
    case 'later-migration': return replace(sql, "where version <= '20261217015420'",
      "where version <= '20261217061040'");
    case 'changed-function': return replace(sql,
      "split_part(statements[1],'$function$',2)", "split_part(statements[1],'$function$',2) || ' '");
    case 'missing-test-event': return replace(sql, 'sandbox_events where received_at <= ' + cutoff,
      'sandbox_events where received_at <= ' + cutoff + " and notification_type <> 'TEST'");
    case 'private-grant': return replace(sql, "not has_schema_privilege(r.oid,'billing_candidate','USAGE,CREATE')",
      "r.rolname <> 'authenticated'");
    case 'missing-refund': return replace(sql, 'sandbox_events where received_at <= ' + cutoff,
      'sandbox_events where received_at <= ' + cutoff + " and not (notification_type='REFUND' and received_at>'2026-12-17 06:00Z')");
    case 'wrong-owner': return replace(sql, 'select f.account_id from', 'select \'00000000-0000-0000-0000-000000000000\'::uuid as account_id from');
    case 'later-sale': return replace(sql, 'sandbox_claims where recorded_at <= ' + cutoff, "sandbox_claims where recorded_at <= '2026-12-17 11:10Z'");
    case 'billing-enabled': return replace(sql, "('billing_disabled', billing_candidate.release_enabled() is false", "('billing_disabled', true is false");
    case 'alert-mismatch': return replace(alert,
      '(select billing_candidate.staging_sandbox_membership_at(f.account_id, f.checked_at) from fixture f) as projected,',
      'null::jsonb as projected,');
    case 'alert-queue': return replace(alert, "'refresh_ready',(select count(*)", "'refresh_ready',(select 1 + count(*)");
    default: throw Error('Unknown scenario');
  }
}
const sql = replay();
assert.match(sql, /begin read only;/);
assert.match(sql, /rollback;\s*$/);
process.stdout.write('-- SIMULATION ONLY. Do not use to certify any restore.\n' + sql);
