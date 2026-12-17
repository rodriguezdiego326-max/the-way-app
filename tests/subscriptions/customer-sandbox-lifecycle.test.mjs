// Prove the read-only evidence query detects broken links, even when row counts match.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { PGlite } from '@electric-sql/pglite';

const query = readFileSync(new URL('./release-host/customer-sandbox-lifecycle.sql', import.meta.url), 'utf8');
test('customer Sandbox evidence fails on incomplete, foreign or reopened lifecycle data', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create schema billing_candidate;
    set search_path=billing_candidate,public;
    create role anon;
    create role authenticated;
    create function billing_candidate.release_enabled() returns boolean language sql as 'select false';
    create function public.billing_sandbox_reconciliation_authorized(text) returns boolean language sql as 'select false';
    create function public.billing_sandbox_reconciliation_target(text) returns jsonb language sql as 'select null::jsonb';
    create function public.billing_record_sandbox_lifecycle() returns boolean language sql as 'select false';
    create function public.billing_commit_sandbox_expiry() returns boolean language sql as 'select false';
    revoke execute on all functions in schema public from public;
    create table purchase_binding_config as select true as singleton,false as enabled;
    create table feature_enforcement_config as table purchase_binding_config;
    create table observations(original_transaction_id text);
    create table staging_family_sandbox_claims(original_transaction_id text);
    create table staging_family_apple_sandbox_events(original_transaction_id text);
    create table sandbox_reconciliation_batches as select 'hash6' as expiry_payload_hash,6 as expiry_notification_id,
      'original' as original_transaction_id,array[1,2,3,4,5,6] as notification_ids,
      'com.rfgforge.solapath.family.monthly' as product_id;
    create table sandbox_reconciliation_observations as select expiry_payload_hash,original_transaction_id,
      product_id,4 as transaction_id,'2026-12-16 18:51:43Z'::timestamptz as expires_at,
      '2026-12-16 19:12:03Z'::timestamptz as observed_at,6 as completed_events,false as eligible,
      'expired' as entitlement_status,2 as apple_status,'Sandbox' as environment from sandbox_reconciliation_batches;
    create table notification_inbox as select n as notification_id,'hash'||n as payload_hash,'Sandbox' as environment,
      'original' as original_transaction_id,least(n,4) as transaction_id,
      (array['SUBSCRIBED','DID_RENEW','DID_RENEW','DID_RENEW','DID_CHANGE_RENEWAL_STATUS','EXPIRED'])[n] as notification_type,
      '2026-12-16 18:51:40Z'::timestamptz+n*interval '1 second' as signed_at,
      '2026-12-16 18:51:48Z'::timestamptz as received_at,'completed' as state,'reconcile' as kind,1 as attempts,
      null::text as lease_token,null::timestamptz as lease_until from generate_series(1,6) n;
  `);
  const evaluate = async () => (await db.exec(query)).find(result => result.rows.length)?.rows[0];
  const baseline = await evaluate();
  assert.equal(baseline.checks,9);
  assert.equal(baseline.passed,true);
  for (const [fault,label] of [
    ["update notification_inbox set payload_hash='changed' where notification_id=6",'four_periods'],
    ["update notification_inbox set environment='Production' where notification_id=2",'ordered_events'],
    ["update notification_inbox set state='queued' where notification_id=4",'completed_once'],
    ["update sandbox_reconciliation_observations set eligible=true",'reconciled_expiry'],
    ["insert into observations values ('original')",'no_paid_binding'],
    ["insert into staging_family_sandbox_claims values ('original')",'separate_staging_bundle'],
    ["grant execute on function public.billing_commit_sandbox_expiry() to authenticated",'operator_only'],
    ["update purchase_binding_config set enabled=true",'disabled'],
    ["create or replace function public.billing_sandbox_reconciliation_authorized(text) returns boolean language sql as 'select true'",'batch_closed'],
  ]) {
    // Each mutation is confined to the local in-memory database.
    await db.exec('begin;'+fault);
    const result=(await db.exec(query.replace('begin read only;', ''))).find(r=>r.rows.length).rows[0];
    assert.equal(result.passed,false);
    assert.ok(result.failed.includes(label),label);
  }
  assert.equal((await evaluate()).passed,true);
});
