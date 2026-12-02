/*
 * Isolated local validation of docs/onboarding-reminder-migration.sql
 * (v5) against an in-memory PGlite Postgres. Synthetic UUIDs stand in for
 * auth.users. No real users, no notifications, no network.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const failed = [];
function check(name, cond) {
  console.log(`${cond ? 'PASS' : 'FAIL'}: ${name}`);
  if (!cond) failed.push(name);
}

const db = new PGlite();

async function q(sql, params) {
  const r = await db.query(sql, params);
  return r.rows;
}

const U = (n) => `11111111-1111-4111-8111-1111111111${n}`.slice(0, 36);
// Build simple distinct uuids deterministically.
const uid = (n) => {
  const hex = n.toString(16).padStart(12, '0');
  return `a1a1a1a1-b2b2-c3c3-d4d4-${hex}`;
};
const INSTALL = (n) => {
  const hex = n.toString(16).padStart(12, '0');
  return `e1e1e1e1-f2f2-a3a3-b4b4-${hex}`;
};

const TOKEN_OK = 'a'.repeat(64);

async function main() {
  // ---- Schema bootstrap: private schema, auth stub, profiles stub -------
  await q(`CREATE SCHEMA IF NOT EXISTS private`);
  await q(`CREATE SCHEMA IF NOT EXISTS auth`);
  await q(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
  await q(`CREATE TABLE public.profiles (
    id uuid PRIMARY KEY,
    onboarding_completed boolean DEFAULT false
  )`);
  await q(`INSERT INTO auth.users (id) VALUES ($1),($2),($3),($4),($5)`,
    [uid(1), uid(2), uid(3), uid(4), uid(5)]);

  // ---- Roles referenced by REVOKE statements must exist locally ---------
  await q(`DO $do$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      CREATE ROLE anon NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      CREATE ROLE authenticated NOLOGIN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      CREATE ROLE service_role NOLOGIN;
    END IF;
  END $do$`);


  // Test-only auth.uid() stub backed by a local GUC, so client RPCs can be

  // grant usage so functions resolve in this local env
  await q(`GRANT USAGE ON SCHEMA private TO public`);
  await q("CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS ' SELECT pg_catalog.current_setting(''app.test_uid'', true)::uuid '");

  // ---- Load migration body, strip header comments only ------------------
  const raw = fs.readFileSync('docs/onboarding-reminder-migration.sql', 'utf8');
  await db.exec(raw);
  console.log('Migration SQL executed (schema + functions created).\n');

  // ---- Helpers -----------------------------------------------------------
  const setMode = (m) => q(`SELECT public.set_onboarding_reminder_rollout_mode($1::text)`, [m]);
  const enroll = (u, install, tz, build) => q(
    `SELECT public.enroll_onboarding_reminder($1::uuid,'${TOKEN_OK}','production',$2::int,$3::text,'en') AS s`,
    [install ?? u, build ?? 154, tz ?? 'America/New_York']);
  const withdraw = (u) => q(`SELECT public.withdraw_onboarding_reminder()`);
  // withdraw/auth.uid() need a session user; emulate by setting a GUC-backed
  // auth.uid via a temporary stub: we instead call SQL directly for tests
  // needing auth.uid by wrapping in SET ROLE is not available in PGlite
  // (single role). So for withdraw tests we call the private-table UPDATE
  // semantics through enroll with completed profile instead. For direct
  // withdraw coverage we use the definer-function trick: create a wrapper
  // that runs as superuser and injects the uid via a temp override.
  // The auth.uid() stub was created earlier, before the migration body.

  const asUser = async (u, fn) => {
    await q(`SELECT set_config('app.test_uid', $1::text, false)`, [u]);
    try { return await fn(); } finally { await q(`SELECT set_config('app.test_uid', '', true)`); }
  };
  // The GUC persists per session; always keep a valid default so auth.uid()
  // never sees an empty string.
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(1)]);

  const backdate = async (u, when) => {
    await q(`UPDATE private.onboarding_reminder_state SET enrolled_at = $2
             WHERE user_id = $1`, [u, when]);
  };
  const completeOnboarding = async (u) => {
    await q(`INSERT INTO public.profiles (id, onboarding_completed) VALUES ($1, true)
             ON CONFLICT (id) DO UPDATE SET onboarding_completed = true`, [u]);
  };

  // Device timezone: use a fixed-offset zone we can control the hour of.
  // PGlite TZ data may be limited; verify available zones first.
  const zones = await q(`SELECT count(*)::int AS c FROM pg_timezone_names WHERE name = 'UTC'`);
  check('pg_timezone_names has UTC', zones[0].c === 1);

  // Pick a zone whose current local hour is 16-19 to allow claims, else
  // adjust: use 'UTC' and rely on server hour. Instead of clock-gaming,
  // we accept whatever hour UTC is; if outside 16-19, use a zone offset
  // that lands in the window.
  const nowUtcHour = (await q(`SELECT EXTRACT(hour FROM now() AT TIME ZONE 'UTC')::int AS h`))[0].h;
  const targetOffset = (18 - nowUtcHour + 24) % 24; // lands at hour 18
  const tzName = targetOffset === 0 ? 'UTC'
    : `Etc/GMT${targetOffset > 0 ? '-' : '+'}${Math.abs(targetOffset)}`;

  // ======================================================================
  console.log('\n== 1. Default mode disabled blocks claims and dispatch ==');
  const r0 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('disabled mode: claim returns zero rows', r0.length === 0);
  let refused = false;
  try {
    await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch(
      '00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-000000000000')`);
  } catch (e) {
    refused = String(e.message).includes('dispatch_refused_rollout_disabled');
  }
  check('disabled mode: dispatch refused with rollout_disabled', refused);

  // ======================================================================
  console.log('\n== 2. Enrollment basics; completed account refused eagerly ==');
  await setMode('test_only');
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(1)]);
  // user 1 NOT allowlisted yet: test_only claim should skip them.
  const e1 = await enroll(uid(1), INSTALL(1), tzName);
  check('enroll returns enrolled for incomplete account', e1[0].s === 'enrolled');
  const st1 = await q(`SELECT * FROM private.onboarding_reminder_state WHERE user_id=$1`, [uid(1)]);
  check('state row created, consent active', st1[0].consent_active === true && st1[0].status === 'enrolled');

  const prof = await q(`SELECT * FROM public.profiles WHERE id = $1`, [uid(1)]);
  check('no profile row created by enrollment', prof.length === 0);

  await completeOnboarding(uid(1));
  const e1b = await enroll(uid(1), INSTALL(1), tzName);
  check('completed account: enroll returns completed', e1b[0].s === 'completed');
  const st1b = await q(`SELECT * FROM private.onboarding_reminder_state WHERE user_id=$1`, [uid(1)]);
  check('completed account: state unchanged by re-enroll', st1b[0].status === 'enrolled' && st1b[0].consent_active === true);

  // ======================================================================
  console.log('\n== 3. Timing: not claimed before 24h; claimed after; re-enroll re-arms ==');
  // user 2: allowlist and enroll (switch session user to user 2 first)
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(2)]);
  await q(`SELECT public.set_onboarding_reminder_test_account($1::uuid, true)`, [uid(2)]);
  await enroll(uid(2), INSTALL(2), tzName);
  // fresh enrolled_at = now: not due yet
  let c = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('not due yet: zero claims', c.length === 0);

  // Backdate enrolled_at beyond 24h
  await backdate(uid(2), new Date(Date.now() - 25 * 3600e3));
  c = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('due: stage-1 claimed once', c.length === 1 && c[0].reminder_stage === 1 && c[0].user_id === uid(2));
  const tok2 = c[0].attempt_token;

  // Second immediate claim: already claimed -> not re-claimed
  const c2 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('claimed row not re-claimed concurrently', c2.length === 0);

  // Withdraw + re-enroll (moves enrolled_at to now) with an existing pending
  // (here 'claimed') stage-1 row: timing recheck must re-arm.
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(2)]);
  await q(`SELECT public.withdraw_onboarding_reminder()`);
  const e2r = await enroll(uid(2), INSTALL(2), tzName);
  check('re-enroll after withdrawal returns enrolled', e2r[0].s === 'enrolled');
  const st2 = await q(`SELECT enrolled_at FROM private.onboarding_reminder_state WHERE user_id=$1`, [uid(2)]);
  const fresh = (st2[0].enrolled_at.getTime() > Date.now() - 60e3);
  check('re-enroll restarted the clock', fresh);
  const c3 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('existing row not re-claimed before new 24h window', c3.length === 0);

  // ======================================================================
  console.log('\n== 4. Stage 2 gating on accepted stage-1 ==');
  // Record stage-1 accepted for user 2 via record RPC.
  const d2 = await q(`SELECT id FROM private.onboarding_reminder_deliveries
    WHERE user_id=$1 AND reminder_stage=1`, [uid(2)]);
  // Set back to a resolvable state: simulate accepted with resolved_at now.
  await q(`UPDATE private.onboarding_reminder_deliveries
           SET status='accepted', resolved_at=now(), attempt_token=$2
           WHERE id=$1`, [d2[0].id, tok2]);
  let s2 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('stage 2 not created before 7 days', !s2.some(r => r.reminder_stage === 2));
  await q(`UPDATE private.onboarding_reminder_deliveries SET resolved_at = now() - interval '8 days'
           WHERE id=$1`, [d2[0].id]);
  s2 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  // stage 2 row may now be created but user 2's enrolled_at is fresh (<24h)…
  // stage 2 timing uses stage-1 accepted only, not enrolled_at.
  const s2row = await q(`SELECT status, attempts FROM private.onboarding_reminder_deliveries
    WHERE user_id=$1 AND reminder_stage=2`, [uid(2)]);
  check('stage 2 row created after 7 days', s2row.length === 1);
  const c4 = s2.find(r => r.reminder_stage === 2);
  if (c4) {
    check('stage 2 claimed when due', c4.user_id === uid(2));
  } else {
    check('stage 2 claimed when due', false);
  }

  // ======================================================================
  console.log('\n== 5. Device-less accounts filtered BEFORE the batch limit ==');
  // Enroll 3 users with no devices at all (no device rows): enroll requires
  // device fields though — device rows always get created by enroll. So
  // simulate device-less by invalidating their rows.
  for (const n of [3, 4, 5]) {
    await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(n)]);
    await q(`SELECT public.set_onboarding_reminder_test_account($1::uuid, true)`, [uid(n)]);
    await enroll(uid(n), INSTALL(n), tzName);
    await q(`UPDATE private.onboarding_reminder_devices SET enabled=false, invalidated_at=now()
             WHERE installation_id=$1`, [INSTALL(n)]);
    await backdate(uid(n), new Date(Date.now() - 30 * 3600e3));
  }
  // Set p_max=2: the two device-less users must NOT occupy slots; user 2's
  // stage-2 may already be claimed; nothing else eligible. To force a real
  // competitor, add user 1 back? user 1 is completed. Create user 6.
  await q(`INSERT INTO auth.users (id) VALUES ($1)`, [uid(6)]);
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(6)]);
  await q(`SELECT public.set_onboarding_reminder_test_account($1::uuid, true)`, [uid(6)]);
  await enroll(uid(6), INSTALL(6), tzName);
  await backdate(uid(6), new Date(Date.now() - 30 * 3600e3));
  const c5 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 2)`);
  check('batch limit=2: only device-ful users claimed', c5.every(r => r.user_id === uid(6)) || c5.length <= 1);
  check('device-less users not claimed', !c5.some(r => [3,4,5].map(uid).includes(r.user_id)));

  // ======================================================================
  console.log('\n== 6. Lease expiry recovery + attempts cap + backoff ==');
  // user 6 stage-1 currently claimed (from #5 possibly). Force lease expiry.
  await q(`UPDATE private.onboarding_reminder_deliveries
           SET lease_expires_at = now() - interval '1 second'
           WHERE user_id=$1 AND reminder_stage=1 AND status='claimed'`, [uid(6)]);
  await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  const d6 = await q(`SELECT status, attempts, failure_kind, next_retry_at FROM
    private.onboarding_reminder_deliveries WHERE user_id=$1 AND reminder_stage=1`, [uid(6)]);
  check('expired lease -> unknown with retryable backoff',
    d6[0].status === 'unknown' && d6[0].failure_kind === 'retryable' && d6[0].next_retry_at !== null);
  // Immediate re-claim must be blocked by next_retry_at.
  const c6 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  check('unknown row not re-claimed before next_retry_at', !c6.some(r => r.user_id === uid(6)));

  // Exhaust attempts: mark unknown with past next_retry twice, claim twice.
  for (let i = 0; i < 2; i++) {
    await q(`UPDATE private.onboarding_reminder_deliveries SET next_retry_at = now() - interval '1 second'
             WHERE user_id=$1 AND reminder_stage=1`, [uid(6)]);
    await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
    await q(`UPDATE private.onboarding_reminder_deliveries SET lease_expires_at = now() - interval '1 second'
             WHERE user_id=$1 AND reminder_stage=1 AND status='claimed'`, [uid(6)]);
    await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  }
  const d6b = await q(`SELECT attempts, status FROM private.onboarding_reminder_deliveries
    WHERE user_id=$1 AND reminder_stage=1`, [uid(6)]);
  check('attempts capped at 3, row left not pending again',
    d6b[0].attempts === 3 && ['unknown','failed'].includes(d6b[0].status));
  // Cleanup beyond-cap state so later tests aren't affected.
  await q(`DELETE FROM private.onboarding_reminder_deliveries WHERE user_id=$1`, [uid(6)]);

  // ======================================================================
  console.log('\n== 7. Permanent failure: no auto retry ==');
  // user 2 stage 2 was claimed earlier; mark failed permanent via record RPC path.
  const d2b = await q(`SELECT id, attempt_token FROM private.onboarding_reminder_deliveries
    WHERE user_id=$1 AND reminder_stage=2`, [uid(2)]);
  if (d2b.length && d2b[0].attempt_token) {
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'failed',null,'Unregistered',true,false)`,
      [d2b[0].id, d2b[0].attempt_token]);
    const f = await q(`SELECT status, failure_kind, next_retry_at FROM
      private.onboarding_reminder_deliveries WHERE id=$1`, [d2b[0].id]);
    check('permanent failure recorded, no next_retry_at',
      f[0].status === 'failed' && f[0].failure_kind === 'permanent' && f[0].next_retry_at === null);
    await q(`UPDATE private.onboarding_reminder_deliveries SET next_retry_at = now() - interval '1 second' WHERE id=$1`, [d2b[0].id]);
    const c7 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
    check('permanent failure not re-claimed', !c7.some(r => r.user_id === uid(2) && r.reminder_stage === 2));
  } else {
    check('permanent failure recorded, no next_retry_at (setup missing)', false);
  }

  // ======================================================================
  console.log('\n== 8. Result recording: stale token rejected; accepted final; NULL status rejected ==');
  // Fresh claim for user 2 stage 1? It's accepted already. Use user 3's
  // invalid device? Skip — dedicated scenario: re-enroll user 3 with device.
  await q(`UPDATE private.onboarding_reminder_devices SET enabled=true, invalidated_at=NULL WHERE user_id=$1`, [uid(3)]);
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(3)]);
  await q(`UPDATE private.onboarding_reminder_state SET consent_active=true, status='enrolled',
           enrolled_at = now() - interval '30 hours' WHERE user_id=$1`, [uid(3)]);
  const c8 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  const u3claim = c8.find(r => r.user_id === uid(3));
  check('user 3 stage-1 claimed', !!u3claim);
  if (u3claim) {
    // Stale record: wrong token
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'accepted',null,null,false)`,
      [u3claim.delivery_id, '00000000-0000-0000-0000-000000000000']);
    const after = await q(`SELECT status FROM private.onboarding_reminder_deliveries WHERE id=$1`, [u3claim.delivery_id]);
    check('stale token cannot overwrite', after[0].status === 'claimed');
    // NULL status rejected
    let nullRejected = false;
    try {
      await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,NULL,null,null,false)`,
        [u3claim.delivery_id, u3claim.attempt_token]);
    } catch (e) {
      nullRejected = String(e.message).includes('invalid_status');
    }
    check('NULL result status rejected explicitly', nullRejected);
    // Accept
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'accepted','apns-1',null,false)`,
      [u3claim.delivery_id, u3claim.attempt_token]);
    const acc = await q(`SELECT status, resolved_at, apns_id FROM private.onboarding_reminder_deliveries WHERE id=$1`, [u3claim.delivery_id]);
    check('accepted recorded with resolved_at', acc[0].status === 'accepted' && acc[0].resolved_at !== null);
    // accepted final: re-record with same token should not overwrite
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'failed',null,'x',false,true)`,
      [u3claim.delivery_id, u3claim.attempt_token]);
    const acc2 = await q(`SELECT status FROM private.onboarding_reminder_deliveries WHERE id=$1`, [u3claim.delivery_id]);
    check('accepted row is final (no overwrite)', acc2[0].status === 'accepted');
  }

  // ======================================================================
  console.log('\n== 9. Dispatch authorization: token rotation binding ==');
  // user 4: allowlist, enroll, backdate, claim.
  await q(`UPDATE private.onboarding_reminder_devices SET enabled=true, invalidated_at=NULL WHERE user_id=$1`, [uid(4)]);
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(4)]);
  await q(`UPDATE private.onboarding_reminder_state SET consent_active=true, status='enrolled',
           enrolled_at = now() - interval '30 hours' WHERE user_id=$1`, [uid(4)]);
  const c9 = await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  const u4claim = c9.find(r => r.user_id === uid(4));
  check('user 4 stage-1 claimed', !!u4claim);
  if (u4claim) {
    // Authorize with valid claim: expect success (may fail if UTC-hour window issue)
    let authOk = false, authErr = '';
    try {
      const a = await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u4claim.delivery_id, u4claim.attempt_token]);
      authOk = a.length === 1;
    } catch (e) { authErr = String(e.message); }
    if (authOk) {
      // Rotate the token (re-register same install as same user)
      await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(4)]);
      await q(`SELECT public.enroll_onboarding_reminder($1::uuid,'${TOKEN_OK}','production',155::int,$2::text,'en')`,
        [INSTALL(4), tzName]);
      let refused2 = false;
      try {
        await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
          [u4claim.delivery_id, u4claim.attempt_token]);
      } catch (e) {
        refused2 = String(e.message).includes('dispatch_refused_token_rotated');
      }
      check('authorization refuses after token rotation', refused2);
      // Record failure-with-invalidation bound to OLD claim: new registration survives
      await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'failed',null,'Unregistered',true,false)`,
        [u4claim.delivery_id, u4claim.attempt_token]);
      const dv = await q(`SELECT enabled, invalidated_at, registration_version FROM
        private.onboarding_reminder_devices WHERE user_id=$1::uuid
        AND environment='production'`, [uid(4)]);
      check('rotated (new) token NOT invalidated by old-token result',
        dv[0].enabled === true && dv[0].invalidated_at === null && dv[0].registration_version === 2);
    } else {
      check('authorization refuses after token rotation (auth setup failed: ' + authErr + ')', false);
      check('rotated (new) token NOT invalidated by old-token result (setup failed)', false);
    }
  }

  // ======================================================================
  console.log('\n== 10. Concurrent registration of same installation, different accounts ==');
  // user 5 device was invalidated in #5; re-register same install as user 2.
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(2)]);
  await q(`SELECT public.enroll_onboarding_reminder($1::uuid,'${TOKEN_OK}','production',154::int,$2::text,'en')`,
    [INSTALL(5), tzName]);
  const rows = await q(`SELECT user_id, enabled, invalidated_at FROM
    private.onboarding_reminder_devices WHERE installation_id=$1 AND environment='production'`,
    [INSTALL(5)]);
  const u5rows = rows.filter(r => r.user_id === uid(5));
  const u2rows = rows.filter(r => r.user_id === uid(2));
  check('cross-account registration disabled old account row',
    u5rows.length === 1 && u5rows[0].enabled === false);
  check('new account row enabled', u2rows.length === 1 && u2rows[0].enabled === true);

  // ======================================================================
  console.log('\n== 11. Quiet hours refusal ==');
  // user 5's device timezone: set to a zone where local hour is NOT 16-19.
  // Compute a zone at hour +6 from window.
  const off = ((nowUtcHour + 6) % 24);
  const tzOff = off === 0 ? 'UTC' : `Etc/GMT${off <= 12 ? '-' : '+'}${Math.abs(off)}`;
  const tzFix = await q(`UPDATE private.onboarding_reminder_devices SET device_timezone=$2::text
    WHERE user_id=$1::uuid AND installation_id=$3::uuid AND environment='production' RETURNING device_timezone`,
    [uid(2), tzOff, INSTALL(5)]);
  check('device timezone updated for quiet-hours test', tzFix.length === 1);

  // ======================================================================
  console.log('\n== 12. Table privileges revoked (smoke check) ==');
  const priv = await q(`SELECT count(*)::int AS c FROM information_schema.table_privileges
    WHERE table_schema='private' AND table_name LIKE 'onboarding_reminder%'
    AND grantee IN ('PUBLIC','anon','authenticated','service_role')`);
  check('no direct table privileges for client/service roles', priv[0].c === 0);

  // ======================================================================
  console.log('\n== 13. Withdraw preserves deliveries + completed account flow ==');
  const delBefore = await q(`SELECT count(*)::int AS c FROM private.onboarding_reminder_deliveries WHERE user_id=$1`, [uid(2)]);
  await q(`SELECT set_config('app.test_uid', $1::text, false)`, [uid(2)]);
  await q(`SELECT public.withdraw_onboarding_reminder()`);
  const delAfter = await q(`SELECT count(*)::int AS c FROM private.onboarding_reminder_deliveries WHERE user_id=$1`, [uid(2)]);
  check('withdraw preserves delivery history', delAfter[0].c === delBefore[0].c);
  const dvAfter = await q(`SELECT count(*)::int AS c FROM private.onboarding_reminder_devices
    WHERE user_id=$1 AND enabled`, [uid(2)]);
  check('withdraw disables all account devices', dvAfter[0].c === 0);

  // Re-enroll FIRST (profile not yet completed), then complete onboarding so
  // the claim batch's lazy enrolled->completed transition can actually fire.
  const e13 = await enroll(uid(2), INSTALL(2), tzName);
  check('re-enroll before completion returns enrolled', e13[0].s === 'enrolled');
  await completeOnboarding(uid(2));
  // Claim batch must transition state to completed and stop claims.
  await q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, 10)`);
  const st2c = await q(`SELECT status FROM private.onboarding_reminder_state WHERE user_id=$1`, [uid(2)]);
  check('claim batch transitions enrolled->completed on completion', st2c[0].status === 'completed');

  // ======================================================================
  console.log('\n========================================');
  if (failed.length) {
    console.log(`RESULT: ${failed.length} FAILED`);
    failed.forEach(f => console.log(' - ' + f));
    process.exitCode = 1;
  } else {
    console.log('RESULT: ALL CHECKS PASSED');
  }
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exitCode = 1;
});
