// A-22 local, synthetic, three-table drill. Both databases, the encrypted copy
// and the ephemeral WebCrypto key live in this process only. No provider backup,
// application data, real identities, Apple signatures or purchase claims.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {openFixture, identity, read, sha256} from './isolated-ledger-fixture.mjs';

const {subtle} = webcrypto;
const tables = {
  lineages: 'original_transaction_id',
  transaction_owners: 'transaction_id',
  observations: 'original_transaction_id, observed_at',
};
const active = '71000000-0000-4000-8000-000000000011';
const revoked = '71000000-0000-4000-8000-000000000012';
const expectedCounts = {lineages:2, transaction_owners:2, observations:3};

async function checkBoundary(db) {
  // Reuse the reviewed role, grant, RLS and disabled-state checks verbatim.
  const checks = await db.exec(read('staging-hosted-verification.sql'));
  assert.match(checks.at(-1).rows[0].result, /^PASS:/);
  const results = await db.exec(read('release-host/operations-health.sql'));
  const {health} = results.find(r => r.rows[0]?.health).rows[0];
  assert.deepEqual(health, {
    billing_enabled:false, notification_ready:0, notification_expired_leases:0, notification_quarantine:0,
    refresh_ready:0, refresh_expired_leases:0, refresh_review:0, stale_active_lineages:0,
  });
  return health;
}

// Sort by the complete primary keys. PostgreSQL JSONB text preserves microseconds
// and consistent object key order without converting timestamps to JS Dates.
async function snapshot(db) {
  const data = {};
  const manifest = {};
  for (const [table,order] of Object.entries(tables)) {
    const {rows:[{payload,count}]} = await db.query(`
      select coalesce(jsonb_agg(to_jsonb(t) order by ${order}), '[]')::text as payload, count(*)::int as count
      from billing_candidate.${table} t`);
    data[table] = payload;
    manifest[table] = {count, sha256:sha256(payload)};
  }
  return {data, manifest};
}

// 'Production' is the table's required environment literal. These inputs exist
// exclusively in PGlite and are inserted through the private storage function.
async function record(db, original, account, status, age) {
  const {rows:[{result}]} = await db.query(`
    select billing_candidate.record_observation($1,$2,$1,
      now()-$4::interval, now()-$4::interval,'com.rfgforge.solapath.plus.monthly',
      $3, now()+interval '1 day', $3::integer=1, 'Production') as result`, [original,account,status,age]);
  return result;
}
async function checkOutcomes(db) {
  const {rows} = await db.query(`select billing_candidate.resolve_purchaser($1) as active,
    billing_candidate.resolve_purchaser($2) as revoked, public.billing_resolve_purchaser($1) as guarded`,
  [active,revoked]);
  assert.deepEqual(rows, [{active:'personal_plus', revoked:'free', guarded:null}]);
}

test('local encrypted ledger recovery rejects tampering and preserves grants, ownership and revocation', async t => {
  const key = await subtle.generateKey({name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
  assert.equal(key.extractable,false);
  const params = {name:'AES-GCM', iv:webcrypto.getRandomValues(new Uint8Array(12)),
    additionalData:Buffer.from(JSON.stringify(identity)), tagLength:128};
  const source = await openFixture();
  let encrypted, before, health;
  try {
    await checkBoundary(source);
    assert.equal(await record(source,'991001',active,1,'2 minutes'),'stored');
    assert.equal(await record(source,'991002',revoked,1,'2 minutes'),'stored');
    assert.equal(await record(source,'991002',revoked,5,'1 minute'),'stored');
    await checkOutcomes(source);
    health = await checkBoundary(source);
    const {data,manifest} = await snapshot(source);
    before = manifest;
    for (const name of Object.keys(tables)) assert.equal(before[name].count,expectedCounts[name]);
    const clear = Buffer.from(JSON.stringify(data));
    try {
      encrypted = new Uint8Array(await subtle.encrypt(params,key,clear));
    } finally { clear.fill(0); }
  } finally { await source.close(); }

  const started = performance.now();
  const target = await openFixture();
  let after;
  try {
    assert.notEqual(source,target);
    await checkBoundary(target);
    const tampered = encrypted.slice();
    tampered[0] ^= 1;
    await assert.rejects(subtle.decrypt(params,key,tampered),{name:'OperationError'});
    const empty = await snapshot(target);
    for (const name of Object.keys(tables)) assert.equal(empty.manifest[name].count,0);
    const clear = Buffer.from(await subtle.decrypt(params,key,encrypted));
    try {
      const payload = JSON.parse(clear.toString('utf8'));
      await target.transaction(async tx => {
        for (const name of Object.keys(tables)) {
          // Names are fixed above. Restored content is always a bound value.
          await tx.query(`insert into billing_candidate.${name}
            select * from jsonb_populate_recordset(null::billing_candidate.${name},$1::jsonb)`,[payload[name]]);
        }
        assert.deepEqual((await snapshot(tx)).manifest,before);
      });
    } finally { clear.fill(0); }
    await checkOutcomes(target);
    assert.equal(await record(target,'991002',active,1,'0 seconds'),'ownership_conflict');
    after = (await snapshot(target)).manifest;
    assert.deepEqual(after,before);
    assert.deepEqual(await checkBoundary(target),health);
  } finally {
    encrypted.fill(0);
    await target.close();
  }
  t.diagnostic(JSON.stringify({scope:'synthetic_pglite_only',identity,before,after,health,
    tamperRejected:true, reassignmentRejected:true, revokedPlan:'free', closedBoth:true,
    restoreAndVerificationMs:Math.round(performance.now()-started)}));
});
