// Run with Node to emit a read-only Postgres regression query. No credentials required.
// Execute only on Staging V2. Require 16 checks and an empty failures array.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const source = read('staging-subscription-alert.sql');
const drill = read('staging-delivery-drill.sql');
const blob = createHash('sha1').update('blob ' + Buffer.byteLength(source) + '\0').update(source).digest('hex');
assert.equal(blob, '7a6c62ce25bcf845c09903ef3942b1e21d180382', 'Review the watch pin before testing a revised decision.');
const decision = source.slice(source.indexOf('), alerts as ('), source.indexOf('from alerts;'));
assert.ok(decision.startsWith('), alerts as ('));
assert.ok(drill.includes(decision.replace(')\nselect jsonb_build_object(', '), decisions as (\nselect jsonb_build_object(')));
assert.ok(!drill.includes('billing_candidate.'));
assert.match(drill,/begin read only;[\s\S]*rollback;\s*$/);

const overrides = [
  ['baseline', {}, []],
  ['scope', {status:'STAGING_SCOPE_MISMATCH'}, ['STAGING_SCOPE_MISMATCH']],
  ['fixture', {status:'SIGNED_PURCHASE_FIXTURE_REQUIRED'}, ['SIGNED_PURCHASE_FIXTURE_REQUIRED']],
  ['entitlement', {status:'ENTITLEMENT_MISMATCH'}, ['ENTITLEMENT_MISMATCH']],
  ['within_window', {status:'ACTIVE_PURCHASE_AWAITING_BINDING'}, []],
  ['overdue', {status:'ACTIVE_PURCHASE_AWAITING_BINDING', overdue_unbound_periods:1}, ['PURCHASE_BINDING_OVERDUE']],
  ['notification', {notification_ready:1}, ['NOTIFICATION_JOBS_READY']],
  ['notification_lease', {notification_expired_leases:1}, ['NOTIFICATION_LEASE_EXPIRED']],
  ['refresh', {refresh_ready:1}, ['REFRESH_JOBS_READY']],
  ['refresh_lease', {refresh_expired_leases:1}, ['REFRESH_LEASE_EXPIRED']],
  ['stale', {stale_active_lineages:1}, ['STALE_ACTIVE_LINEAGE']],
  ['review_baseline_exceeded', {notification_quarantine:7}, ['NOTIFICATION_REVIEW_ADDED']],
  ['new_notification', {new_notification_reviews:1}, ['NOTIFICATION_REVIEW_ADDED']],
  ['review_refresh_exceeded', {refresh_review:4}, ['REFRESH_REVIEW_ADDED']],
  ['new_refresh', {new_refresh_reviews:1}, ['REFRESH_REVIEW_ADDED']],
  ['combined', {refresh_ready:2, notification_ready:3}, ['NOTIFICATION_JOBS_READY','REFRESH_JOBS_READY']]
];
const data = overrides.map(([name,changes,expected])=>({name, expected, inputs:{
  checked_at:'2026-12-18T18:00:00Z',current_plan:'free',billing_enabled:false,
  status:'MATCHED',overdue_unbound_periods:0,notification_ready:0,notification_expired_leases:0,
  refresh_ready:0,refresh_expired_leases:0,stale_active_lineages:0,notification_quarantine:6,
  refresh_review:3,new_notification_reviews:0,new_refresh_reviews:0,...changes
}}));
assert.equal(data.length, 16);
assert.ok(!JSON.stringify(data).includes("'"));
const scenarios=`begin read only;
with scenarios as (
  select * from jsonb_to_recordset('${JSON.stringify(data)}'::jsonb)
    as x(name text, inputs jsonb, expected jsonb)
), results as (
  select name, expected, actual.staging_subscription_alert as output
  from scenarios cross join lateral (
    with staging_check as (select inputs as health),
    queue_check as (select inputs as health),
    review_check as (select
      (inputs->>'new_notification_reviews')::int as new_notification_reviews,
      (inputs->>'new_refresh_reviews')::int as new_refresh_reviews
    ${decision}from alerts
  ) actual
)
`;
const report = process.argv[2]==='--synthetic-responses'
 ? 'select name,expected,output from results order by name;'
 : `select count(*) as checks, coalesce(array_agg(name order by name) filter (
  where output->'issue_codes' is distinct from expected
     or output->>'state' is distinct from case when expected='[]'::jsonb then 'QUIET' else 'ALERT' end
), array[]::text[]) as failures from results;`;
process.stdout.write(scenarios+report+'\nrollback;\n');
