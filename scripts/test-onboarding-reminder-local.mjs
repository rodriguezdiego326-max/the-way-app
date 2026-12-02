/*
 * Isolated local validation of docs/onboarding-reminder-migration.sql (v5)
 * against an in-memory PGlite Postgres. Synthetic UUIDs stand in for
 * auth.users. No real users, no notifications, no network.
 *
 * LIMITATION: PGlite runs one statement at a time on a single connection,
 * so every "concurrency" scenario here exercises the state another worker
 * would observe (lock-time re-checks), not truly simultaneous sessions.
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

const uid = (n) => {
  const hex = n.toString(16).padStart(12, '0');
  return `a1a1a1a1-b2b2-c3c3-d4d4-${hex}`;
};
const INSTALL = (n) => {
  const hex = n.toString(16).padStart(12, '0');
  return `e1e1e1e1-f2f2-a3a3-b4b4-${hex}`;
};

const TOKEN_OK = 'a'.repeat(64);
const MIN = 60e3;

async function main() {
  // ---- Schema bootstrap: private schema, auth stub, profiles stub -------
  await q(`CREATE SCHEMA IF NOT EXISTS private`);
  await q(`CREATE SCHEMA IF NOT EXISTS auth`);
  await q(`CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid())`);
  await q(`CREATE TABLE public.profiles (
    id uuid PRIMARY KEY,
    onboarding_completed boolean DEFAULT false
  )`);
  for (let n = 1; n <= 23; n++) {
    await q(`INSERT INTO auth.users (id) VALUES ($1)`, [uid(n)]);
  }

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

  await q(`GRANT USAGE ON SCHEMA private TO public`);
  await q("CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS ' SELECT pg_catalog.current_setting(''app.test_uid'', true)::uuid '");

  // ---- Load migration body ----------------------------------------------
  // Default: the reviewed file, fresh. OR_MIGRATION_FILES (comma-separated)
  // replays a different bootstrap sequence, e.g. the applied foundation files
  // plus a corrective migration, to validate a corrected live-equivalent DB.
  const migrationFiles = (
    process.env.OR_MIGRATION_FILES ?? 'docs/onboarding-reminder-migration.sql'
  ).split(',').map((f) => f.trim());
  for (const file of migrationFiles) {
    await db.exec(fs.readFileSync(file, 'utf8'));
  }
  console.log(`Migration SQL executed: ${migrationFiles.join(' -> ')}\n`);

  // ---- Helpers -----------------------------------------------------------
  const setMode = (m) =>
    q(`SELECT public.set_onboarding_reminder_rollout_mode($1::text)`, [m]);
  const setUser = (u) =>
    q(`SELECT set_config('app.test_uid', $1::text, false)`, [u]);
  const enroll = (u, install, tz) => q(
    `SELECT public.enroll_onboarding_reminder($1::uuid,'${TOKEN_OK}','production',154::int,$2::text,'en') AS s`,
    [install ?? u, tz]);
  const allow = (u) =>
    q(`SELECT public.set_onboarding_reminder_test_account($1::uuid, true)`, [u]);
  const backdateHours = (u, hours) =>
    q(`UPDATE private.onboarding_reminder_state
       SET enrolled_at = now() - make_interval(hours => $2::int)
       WHERE user_id = $1`, [u, hours]);
  const completeOnboarding = (u) =>
    q(`INSERT INTO public.profiles (id, onboarding_completed) VALUES ($1, true)
       ON CONFLICT (id) DO UPDATE SET onboarding_completed = true`, [u]);
  const stage1Row = (u) => q(
    `SELECT * FROM private.onboarding_reminder_deliveries
     WHERE user_id=$1 AND reminder_stage=1`, [u]);
  const stage2Row = (u) => q(
    `SELECT * FROM private.onboarding_reminder_deliveries
     WHERE user_id=$1 AND reminder_stage=2`, [u]);
  const claim = (max = 10) =>
    q(`SELECT * FROM public.claim_onboarding_reminder_batch(60, $1::int)`, [max]);

  // Pick REAL timezone names from pg_timezone_names by their actual current
  // local hour (fixed-offset Etc/GMT zones preferred; never synthesized).
  const zoneForHour = async (hour) => {
    let rows = await q(
      `SELECT name FROM pg_timezone_names
       WHERE EXTRACT(hour FROM (now() AT TIME ZONE name))::int = $1::int
         AND name LIKE 'Etc/GMT%' ORDER BY name LIMIT 1`, [hour]);
    if (rows.length === 0) {
      rows = await q(
        `SELECT name FROM pg_timezone_names
         WHERE EXTRACT(hour FROM (now() AT TIME ZONE name))::int = $1::int
         ORDER BY name LIMIT 1`, [hour]);
    }
    return rows[0]?.name ?? null;
  };
  const ALLOW_TZ = await zoneForHour(18);   // inside the 16:00-20:00 window
  const QUIET_TZ = await zoneForHour(3);    // outside the window
  check('allow-hour zone found in pg_timezone_names', !!ALLOW_TZ);
  check('quiet-hour zone found in pg_timezone_names', !!QUIET_TZ);
  const hourOf = async (tz) => (await q(
    `SELECT EXTRACT(hour FROM (now() AT TIME ZONE $1::text))::int AS h`, [tz]))[0].h;
  check('allow-hour zone local hour is inside 16-19',
    ALLOW_TZ && (await hourOf(ALLOW_TZ)) >= 16 && (await hourOf(ALLOW_TZ)) <= 19);
  check('quiet-hour zone local hour is outside 16-19',
    QUIET_TZ && ((await hourOf(QUIET_TZ)) < 16 || (await hourOf(QUIET_TZ)) > 19));

  // ======================================================================
  console.log('\n== 1. Default mode disabled blocks claims and dispatch ==');
  const r0 = await claim();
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
  console.log('\n== 1b. Expired-lease recovery also runs while disabled ==');
  setUser(uid(1));
  await allow(uid(1));
  await enroll(uid(1), INSTALL(1), ALLOW_TZ);
  await backdateHours(uid(1), 25);
  await setMode('test_only');
  const c1b = await claim();
  check('test_only allowlisted user claimed', c1b.length === 1 && c1b[0].user_id === uid(1));
  await setMode('disabled');
  await q(`UPDATE private.onboarding_reminder_deliveries
           SET lease_expires_at = now() - interval '1 second'
           WHERE user_id=$1 AND reminder_stage=1 AND status='claimed'`, [uid(1)]);
  await claim();
  const d1b = (await stage1Row(uid(1)))[0];
  check('disabled mode: expired lease still recovered to unknown',
    d1b.status === 'unknown' && d1b.failure_kind === 'retryable'
      && d1b.next_retry_at !== null && d1b.resolved_at !== null);
  const delta1b = new Date(d1b.next_retry_at) - new Date(d1b.resolved_at);
  check('recovery backoff at attempt 1 is 5 minutes',
    Math.abs(delta1b - 5 * MIN) < 5000);
  await setMode('test_only');

  // ======================================================================
  console.log('\n== 2. Enrollment basics; completed account refused eagerly ==');
  setUser(uid(1));
  const e1 = await enroll(uid(1), INSTALL(1), ALLOW_TZ);
  check('enroll returns enrolled for incomplete account', e1[0].s === 'enrolled');
  const st1 = (await q(`SELECT * FROM private.onboarding_reminder_state WHERE user_id=$1`, [uid(1)]))[0];
  check('state row created, consent active', st1.consent_active === true && st1.status === 'enrolled');
  const prof = await q(`SELECT * FROM public.profiles WHERE id = $1`, [uid(1)]);
  check('no profile row created by enrollment', prof.length === 0);

  await completeOnboarding(uid(1));
  const e1b = await enroll(uid(1), INSTALL(1), ALLOW_TZ);
  check('completed account: enroll returns completed', e1b[0].s === 'completed');
  const st1b = (await q(`SELECT * FROM private.onboarding_reminder_state WHERE user_id=$1`, [uid(1)]))[0];
  check('completed account: state row NOT updated to completed by enroll',
    st1b.status === 'enrolled' && st1b.consent_active === true);

  // ======================================================================
  console.log('\n== 3. Re-enrollment re-arms 24h for existing pending/failed/unknown rows ==');
  setUser(uid(2));
  await allow(uid(2));
  await enroll(uid(2), INSTALL(2), ALLOW_TZ);
  await backdateHours(uid(2), 25);
  let c3 = await claim();
  check('due: stage-1 claimed once', c3.length === 1 && c3[0].reminder_stage === 1 && c3[0].user_id === uid(2));
  const d2id = c3[0].delivery_id;

  // Three rounds: put the SAME stage-1 row into pending / retryable-failed /
  // unknown with retry times already due, re-enroll (clock restart), and
  // verify the fresh 24-hour window gates each state.
  const rounds = [
    { label: 'pending', set: `status='pending', attempts=1, next_retry_at=NULL,
        resolved_at=NULL, failure_kind=NULL` },
    { label: 'retryable failed', set: `status='failed', attempts=1,
        failure_kind='retryable', next_retry_at=now() - interval '1 second',
        resolved_at=now() - interval '1 second'` },
    { label: 'unknown', set: `status='unknown', attempts=1,
        failure_kind='retryable', next_retry_at=now() - interval '1 second',
        resolved_at=now() - interval '1 second'` },
  ];
  for (const round of rounds) {
    setUser(uid(2));
    await q(`SELECT public.withdraw_onboarding_reminder()`);
    await q(`UPDATE private.onboarding_reminder_deliveries SET ${round.set}
             WHERE id=$1`, [d2id]);
    await enroll(uid(2), INSTALL(2), ALLOW_TZ);
    const stFresh = (await q(`SELECT enrolled_at FROM private.onboarding_reminder_state
      WHERE user_id=$1`, [uid(2)]))[0];
    check(`re-enroll restarted clock (${round.label})`,
      new Date(stFresh.enrolled_at).getTime() > Date.now() - 60e3);
    const before = await claim();
    check(`existing ${round.label} row (retry due) NOT claimed before new 24h`,
      before.length === 0);
    await backdateHours(uid(2), 25);
    const after = await claim();
    check(`existing ${round.label} row claimed after new 24h window`,
      after.length === 1 && after[0].delivery_id === d2id && after[0].user_id === uid(2));
  }

  // ======================================================================
  console.log('\n== 4. Stage 2: 24h re-enrollment gate AND 7-day acceptance gate ==');
  setUser(uid(2));
  await q(`SELECT public.withdraw_onboarding_reminder()`);
  await enroll(uid(2), INSTALL(2), ALLOW_TZ); // fresh clock, stage-2 row may exist
  await q(`UPDATE private.onboarding_reminder_deliveries
           SET status='accepted', resolved_at = now() - interval '8 days'
           WHERE id=$1`, [d2id]);
  let c4 = await claim();
  const s2a = await stage2Row(uid(2));
  check('stage-2 row created after 7-day acceptance gate',
    s2a.length === 1 && s2a[0].status === 'pending');
  check('stage 2 NOT claimed before 24h after re-enrollment', c4.length === 0);
  await backdateHours(uid(2), 25);
  c4 = await claim();
  check('stage 2 claimed once both gates pass',
    c4.length === 1 && c4[0].reminder_stage === 2 && c4[0].user_id === uid(2));

  // Dispatch-side: the 24h gate must also apply to stage 2 in authorize.
  const s2claim = c4[0];
  setUser(uid(2));
  await q(`SELECT public.withdraw_onboarding_reminder()`);
  await enroll(uid(2), INSTALL(2), ALLOW_TZ); // clock restart, version bump
  let refused4 = false;
  try {
    await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
      [s2claim.delivery_id, s2claim.attempt_token]);
  } catch (e) {
    refused4 = String(e.message).includes('dispatch_refused_not_due_yet');
  }
  check('authorize refuses stage 2 before 24h after re-enrollment', refused4);

  // ======================================================================
  console.log('\n== 5. Device-less accounts filtered BEFORE the batch limit ==');
  for (const n of [3, 4, 5]) {
    setUser(uid(n));
    await allow(uid(n));
    await enroll(uid(n), INSTALL(n), ALLOW_TZ);
    await q(`UPDATE private.onboarding_reminder_devices SET enabled=false, invalidated_at=now()
             WHERE installation_id=$1`, [INSTALL(n)]);
    await backdateHours(uid(n), 30);
  }
  setUser(uid(6));
  await allow(uid(6));
  await enroll(uid(6), INSTALL(6), ALLOW_TZ);
  await backdateHours(uid(6), 30);
  const c5 = await claim(2);
  check('batch limit=2: eligible device-ful account IS claimed (non-empty)',
    c5.length >= 1 && c5.some(r => r.user_id === uid(6)));
  check('device-less users occupy no slots and are not claimed',
    !c5.some(r => [3, 4, 5].map(uid).includes(r.user_id)));

  // ======================================================================
  console.log('\n== 6. Lease expiry recovery, attempts cap, exact backoff ==');
  setUser(uid(7));
  await allow(uid(7));
  await enroll(uid(7), INSTALL(7), ALLOW_TZ);
  await backdateHours(uid(7), 30);
  const c6 = await claim();
  check('user 7 stage-1 claimed', c6.length === 1 && c6[0].user_id === uid(7));
  const expectIntervals = [5 * MIN, 30 * MIN, 240 * MIN];
  for (let attempt = 1; attempt <= 3; attempt++) {
    await q(`UPDATE private.onboarding_reminder_deliveries
             SET lease_expires_at = now() - interval '1 second'
             WHERE user_id=$1 AND reminder_stage=1 AND status='claimed'`, [uid(7)]);
    await claim();
    const d = (await stage1Row(uid(7)))[0];
    check(`expired lease recovered to unknown (attempt ${attempt})`,
      d.status === 'unknown' && d.attempts === attempt
        && d.failure_kind === 'retryable' && d.next_retry_at !== null);
    const delta = new Date(d.next_retry_at) - new Date(d.resolved_at);
    check(`recovery backoff at attempt ${attempt} is ${
      [5, 30, 240][attempt - 1]} minutes`,
      Math.abs(delta - expectIntervals[attempt - 1]) < 5000);
    if (attempt < 3) {
      await q(`UPDATE private.onboarding_reminder_deliveries
               SET next_retry_at = now() - interval '1 second'
               WHERE user_id=$1 AND reminder_stage=1`, [uid(7)]);
      const rec = await claim();
      check(`unknown row re-claimed after backoff due (attempt ${attempt + 1})`,
        rec.some(r => r.user_id === uid(7)));
    }
  }
  await q(`UPDATE private.onboarding_reminder_deliveries
           SET next_retry_at = now() - interval '1 second'
           WHERE user_id=$1 AND reminder_stage=1`, [uid(7)]);
  const c6end = await claim();
  check('attempts capped at 3: no further claim', !c6end.some(r => r.user_id === uid(7)));
  await q(`DELETE FROM private.onboarding_reminder_deliveries WHERE user_id=$1`, [uid(7)]);

  // ======================================================================
  console.log('\n== 7. Permanent failure: no auto retry ==');
  setUser(uid(8));
  await allow(uid(8));
  await enroll(uid(8), INSTALL(8), ALLOW_TZ);
  await backdateHours(uid(8), 30);
  const c7 = await claim();
  const u8claim = c7.find(r => r.user_id === uid(8));
  check('user 8 stage-1 claimed', !!u8claim);
  if (u8claim) {
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'failed',null,'Unregistered',false,false)`,
      [u8claim.delivery_id, u8claim.attempt_token]);
    const f = (await q(`SELECT status, failure_kind, next_retry_at FROM
      private.onboarding_reminder_deliveries WHERE id=$1`, [u8claim.delivery_id]))[0];
    check('permanent failure recorded, no next_retry_at',
      f.status === 'failed' && f.failure_kind === 'permanent' && f.next_retry_at === null);
    await q(`UPDATE private.onboarding_reminder_deliveries
             SET next_retry_at = now() - interval '1 second' WHERE id=$1`, [u8claim.delivery_id]);
    const c7b = await claim();
    check('permanent failure not re-claimed',
      !c7b.some(r => r.user_id === uid(8)));
  }

  // ======================================================================
  console.log('\n== 8. Result recording: stale token, NULL status, accepted final ==');
  setUser(uid(9));
  await allow(uid(9));
  await enroll(uid(9), INSTALL(9), ALLOW_TZ);
  await backdateHours(uid(9), 30);
  const c8 = await claim();
  const u9claim = c8.find(r => r.user_id === uid(9));
  check('user 9 stage-1 claimed', !!u9claim);
  if (u9claim) {
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'accepted',null,null,false)`,
      [u9claim.delivery_id, '00000000-0000-0000-0000-000000000000']);
    const after = (await q(`SELECT status FROM private.onboarding_reminder_deliveries
      WHERE id=$1`, [u9claim.delivery_id]))[0];
    check('stale token cannot overwrite', after.status === 'claimed');
    let nullRejected = false;
    try {
      await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,NULL,null,null,false)`,
        [u9claim.delivery_id, u9claim.attempt_token]);
    } catch (e) {
      nullRejected = String(e.message).includes('invalid_status');
    }
    check('NULL result status rejected explicitly', nullRejected);
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'accepted','apns-1',null,false)`,
      [u9claim.delivery_id, u9claim.attempt_token]);
    const acc = (await q(`SELECT status, resolved_at, apns_id FROM
      private.onboarding_reminder_deliveries WHERE id=$1`, [u9claim.delivery_id]))[0];
    check('accepted recorded with resolved_at',
      acc.status === 'accepted' && acc.resolved_at !== null);
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'failed',null,'x',false,true)`,
      [u9claim.delivery_id, u9claim.attempt_token]);
    const acc2 = (await q(`SELECT status FROM private.onboarding_reminder_deliveries
      WHERE id=$1`, [u9claim.delivery_id]))[0];
    check('accepted row is final (no overwrite)', acc2.status === 'accepted');
  }

  // ======================================================================
  console.log('\n== 9. Dispatch authorization: token rotation binding ==');
  setUser(uid(10));
  await allow(uid(10));
  await enroll(uid(10), INSTALL(10), ALLOW_TZ);
  await backdateHours(uid(10), 30);
  const c9 = await claim();
  const u10claim = c9.find(r => r.user_id === uid(10));
  check('user 10 stage-1 claimed', !!u10claim);
  if (u10claim) {
    const a = await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
      [u10claim.delivery_id, u10claim.attempt_token]);
    check('authorization succeeds for valid claim', a.length === 1);
    await enroll(uid(10), INSTALL(10), ALLOW_TZ); // re-register: version bump, clock kept
    let refused2 = false;
    try {
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u10claim.delivery_id, u10claim.attempt_token]);
    } catch (e) {
      refused2 = String(e.message).includes('dispatch_refused_token_rotated');
    }
    check('authorization refuses after token rotation', refused2);
    await q(`SELECT public.record_onboarding_reminder_result($1::uuid,$2::uuid,'failed',null,'Unregistered',true,false)`,
      [u10claim.delivery_id, u10claim.attempt_token]);
    const dv = (await q(`SELECT enabled, invalidated_at, registration_version FROM
      private.onboarding_reminder_devices WHERE user_id=$1
      AND environment='production'`, [uid(10)]))[0];
    check('rotated (new) token NOT invalidated by old-token result',
      dv.enabled === true && dv.invalidated_at === null && dv.registration_version === 2);
  }

  // ======================================================================
  console.log('\n== 10. Account switch: B registers the installation A holds ==');
  setUser(uid(11));
  await allow(uid(11));
  await enroll(uid(11), INSTALL(100), ALLOW_TZ);
  const aBefore = (await q(`SELECT enabled, invalidated_at, registration_version FROM
    private.onboarding_reminder_devices
    WHERE user_id=$1 AND installation_id=$2 AND environment='production'`,
    [uid(11), INSTALL(100)]))[0];
  check('account A device enabled and valid before switch',
    aBefore.enabled === true && aBefore.invalidated_at === null);
  setUser(uid(12));
  await allow(uid(12));
  await enroll(uid(12), INSTALL(100), ALLOW_TZ);
  const rowsSwitch = await q(`SELECT user_id, enabled, invalidated_at, registration_version FROM
    private.onboarding_reminder_devices
    WHERE installation_id=$1 AND environment='production' ORDER BY user_id`,
    [INSTALL(100)]);
  const aRow = rowsSwitch.find(r => r.user_id === uid(11));
  const bRow = rowsSwitch.find(r => r.user_id === uid(12));
  check('account A row disabled after B registers same installation',
    aRow && aRow.enabled === false && aRow.invalidated_at !== null);
  check('account B row enabled after registering same installation',
    bRow && bRow.enabled === true && bRow.invalidated_at === null);

  // ======================================================================
  console.log('\n== 11. Exact quiet-hours refusal in dispatch authorization ==');
  setUser(uid(13));
  await allow(uid(13));
  await enroll(uid(13), INSTALL(13), ALLOW_TZ);
  await backdateHours(uid(13), 30);
  const c11 = await claim();
  const u13claim = c11.find(r => r.user_id === uid(13));
  check('user 13 stage-1 claimed inside allow window', !!u13claim);
  if (u13claim) {
    // device_id is not part of the claim's public RETURNS; read it from
    // the delivery row (same value the authorize RPC will resolve).
    const dev13 = (await q(`SELECT device_id FROM private.onboarding_reminder_deliveries
      WHERE id=$1`, [u13claim.delivery_id]))[0].device_id;
    let refusedQ = false, refusedErr = '';
    try {
      await q(`UPDATE private.onboarding_reminder_devices SET device_timezone=$2::text
               WHERE id=$1::uuid`, [dev13, QUIET_TZ]);
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u13claim.delivery_id, u13claim.attempt_token]);
    } catch (e) {
      refusedErr = String(e.message);
      refusedQ = refusedErr.includes('dispatch_refused_quiet_hours');
    }
    check(`authorize refuses with exact dispatch_refused_quiet_hours (got: ${refusedErr || 'success'})`,
      refusedQ);
    await q(`UPDATE private.onboarding_reminder_devices SET device_timezone=$2::text
             WHERE id=$1::uuid`, [dev13, ALLOW_TZ]);
    const a11 = await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
      [u13claim.delivery_id, u13claim.attempt_token]);
    check('authorize succeeds again after quiet hours end', a11.length === 1);
  }

  // ======================================================================
  console.log('\n== 12. Table privileges revoked (smoke check) ==');
  const priv = await q(`SELECT count(*)::int AS c FROM information_schema.table_privileges
    WHERE table_schema='private' AND table_name LIKE 'onboarding_reminder%'
    AND grantee IN ('PUBLIC','anon','authenticated','service_role')`);
  check('no direct table privileges for client/service roles', priv[0].c === 0);

  // ======================================================================
  console.log('\n== 13. Withdraw preserves deliveries; lazy completion transition ==');
  setUser(uid(2));
  const delBefore = (await q(`SELECT count(*)::int AS c FROM
    private.onboarding_reminder_deliveries WHERE user_id=$1`, [uid(2)]))[0].c;
  await q(`SELECT public.withdraw_onboarding_reminder()`);
  const delAfter = (await q(`SELECT count(*)::int AS c FROM
    private.onboarding_reminder_deliveries WHERE user_id=$1`, [uid(2)]))[0].c;
  check('withdraw preserves delivery history', delAfter === delBefore);
  const dvAfter = (await q(`SELECT count(*)::int AS c FROM private.onboarding_reminder_devices
    WHERE user_id=$1 AND enabled`, [uid(2)]))[0].c;
  check('withdraw disables all account devices', dvAfter === 0);
  const e13 = await enroll(uid(2), INSTALL(2), ALLOW_TZ);
  check('re-enroll before completion returns enrolled', e13[0].s === 'enrolled');
  await completeOnboarding(uid(2));
  await claim();
  const st2c = (await q(`SELECT status FROM private.onboarding_reminder_state
    WHERE user_id=$1`, [uid(2)]))[0];
  check('claim batch transitions enrolled->completed on completion', st2c.status === 'completed');

  // ======================================================================
  console.log('\n== 14. test_only excludes a fully eligible non-allowlisted account ==');
  setUser(uid(15));
  await enroll(uid(15), INSTALL(15), ALLOW_TZ); // deliberately NOT allowlisted
  await backdateHours(uid(15), 30);
  let c14 = await claim();
  check('fully eligible non-allowlisted account not claimed in test_only',
    c14.length === 0 && !c14.some(r => r.user_id === uid(15)));
  await allow(uid(15));
  c14 = await claim();
  check('same account claimed once allowlisted (positive control)',
    c14.length === 1 && c14[0].user_id === uid(15));

  // ======================================================================
  console.log('\n== 15. Terminal stage 1 never creates stage 2 ==');
  setUser(uid(16));
  await allow(uid(16));
  await enroll(uid(16), INSTALL(16), ALLOW_TZ);
  await backdateHours(uid(16), 30);
  await q(`INSERT INTO private.onboarding_reminder_deliveries
           (user_id, reminder_stage, status, attempts, failure_kind, resolved_at)
           VALUES ($1, 1, 'failed', 3, 'permanent', now() - interval '8 days')`, [uid(16)]);
  const c15 = await claim();
  check('permanently failed stage 1 not re-claimed', !c15.some(r => r.user_id === uid(16)));
  check('terminal failed stage 1 never created stage 2', (await stage2Row(uid(16))).length === 0);

  setUser(uid(17));
  await allow(uid(17));
  await enroll(uid(17), INSTALL(17), ALLOW_TZ);
  await backdateHours(uid(17), 30);
  await q(`INSERT INTO private.onboarding_reminder_deliveries
           (user_id, reminder_stage, status, attempts, failure_kind,
            next_retry_at, resolved_at)
           VALUES ($1, 1, 'unknown', 3, 'retryable', now() - interval '1 second',
                   now() - interval '8 days')`, [uid(17)]);
  const c15b = await claim();
  check('exhausted unknown stage 1 not re-claimed', !c15b.some(r => r.user_id === uid(17)));
  check('terminal unknown stage 1 never created stage 2', (await stage2Row(uid(17))).length === 0);

  // ======================================================================
  console.log('\n== 16. Rollout matrix (fail-closed) + post-claim refusals ==');
  // 16a. disabled + allowlisted must grant NOTHING (claim and dispatch).
  setUser(uid(18));
  await allow(uid(18));
  await enroll(uid(18), INSTALL(18), ALLOW_TZ);
  await backdateHours(uid(18), 30);
  await setMode('test_only');
  const c16pre = await claim(); // obtain a valid claim while test_only
  const u18claim = c16pre.find(r => r.user_id === uid(18));
  check('disabled scenario: valid claim obtained while test_only', !!u18claim);
  await setMode('disabled');
  check('disabled + allowlisted: claim grants NOTHING', (await claim()).length === 0);
  let refused16 = false;
  if (u18claim) {
    try {
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u18claim.delivery_id, u18claim.attempt_token]);
    } catch (e) {
      refused16 = String(e.message).includes('dispatch_refused_rollout_disabled');
    }
  }
  check('disabled + allowlisted: dispatch refused rollout_disabled', refused16);

  // 16b. Full matrix on one eligible account, one claim per mode state.
  setUser(uid(19));
  await enroll(uid(19), INSTALL(19), ALLOW_TZ); // NOT allowlisted initially
  await backdateHours(uid(19), 30);
  await setMode('disabled');
  check('matrix disabled non-allowlisted: no claim', (await claim()).length === 0);
  await allow(uid(19));
  check('matrix disabled allowlisted: no claim', (await claim()).length === 0);
  await setMode('test_only');
  check('matrix test_only allowlisted: claim succeeds',
    (await claim()).length === 1);
  const u19claim = (await q(`SELECT id, attempt_token FROM
    private.onboarding_reminder_deliveries WHERE user_id=$1 AND reminder_stage=1`,
    [uid(19)]))[0];
  await setMode('disabled');
  check('matrix disabled non-allowlisted (2nd pass): no claim',
    (await claim()).length === 0);
  await setMode('test_only');
  await q(`SELECT public.set_onboarding_reminder_test_account($1::uuid, false)`,
    [uid(19)]);
  check('matrix test_only allowlist-removed: no NEW claim',
    (await claim()).some(r => r.user_id === uid(19)) === false);
  await allow(uid(19));

  // 16c. Dispatch refuses a previously valid claim after each state change.
  // Withdrawal:
  setUser(uid(20));
  await allow(uid(20));
  await enroll(uid(20), INSTALL(20), ALLOW_TZ);
  await backdateHours(uid(20), 30);
  await setMode('test_only');
  const c16c1 = await claim();
  const u20claim = c16c1.find(r => r.user_id === uid(20));
  check('withdrawal scenario: valid claim obtained', !!u20claim);
  if (u20claim) {
    await q(`SELECT public.withdraw_onboarding_reminder()`); // sets uid(20)
    let refused20 = false;
    try {
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u20claim.delivery_id, u20claim.attempt_token]);
    } catch (e) {
      refused20 = String(e.message).includes('dispatch_refused_consent_lost');
    }
    check('dispatch refuses after withdrawal (consent_lost)', refused20);
    await enroll(uid(20), INSTALL(20), ALLOW_TZ); // restore for next sub-case
    await q(`UPDATE private.onboarding_reminder_deliveries
             SET status='claimed', attempt_token=$2::uuid,
                 lease_expires_at = now() + interval '10 minutes'
             WHERE id=$1::uuid`, [u20claim.delivery_id, u20claim.attempt_token]);
  }

  // Completion:
  setUser(uid(21));
  await allow(uid(21));
  await enroll(uid(21), INSTALL(21), ALLOW_TZ);
  await backdateHours(uid(21), 30);
  const c16c2 = await claim();
  const u21claim = c16c2.find(r => r.user_id === uid(21));
  check('completion scenario: valid claim obtained', !!u21claim);
  if (u21claim) {
    await completeOnboarding(uid(21));
    let refused21 = false;
    try {
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u21claim.delivery_id, u21claim.attempt_token]);
    } catch (e) {
      refused21 = String(e.message).includes('dispatch_refused_onboarding_completed');
    }
    check('dispatch refuses after completion (onboarding_completed)', refused21);
  }

  // Rollout disablement after a valid claim:
  setUser(uid(22));
  await allow(uid(22));
  await enroll(uid(22), INSTALL(22), ALLOW_TZ);
  await backdateHours(uid(22), 30);
  const c16c3 = await claim();
  const u22claim = c16c3.find(r => r.user_id === uid(22));
  check('disablement scenario: valid claim obtained', !!u22claim);
  if (u22claim) {
    await setMode('disabled');
    let refused22 = false;
    try {
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u22claim.delivery_id, u22claim.attempt_token]);
    } catch (e) {
      refused22 = String(e.message).includes('dispatch_refused_rollout_disabled');
    }
    check('dispatch refuses after rollout disablement', refused22);
    await setMode('test_only');
  }

  // Allowlist removal after a valid claim:
  setUser(uid(23));
  await allow(uid(23));
  await enroll(uid(23), INSTALL(23), ALLOW_TZ);
  await backdateHours(uid(23), 30);
  const c16c4 = await claim();
  const u23claim = c16c4.find(r => r.user_id === uid(23));
  check('de-allowlist scenario: valid claim obtained', !!u23claim);
  if (u23claim) {
    await q(`SELECT public.set_onboarding_reminder_test_account($1::uuid, false)`,
      [uid(23)]);
    let refused23 = false;
    try {
      await q(`SELECT * FROM public.authorize_onboarding_reminder_dispatch($1::uuid,$2::uuid)`,
        [u23claim.delivery_id, u23claim.attempt_token]);
    } catch (e) {
      refused23 = String(e.message).includes('dispatch_refused_not_allowlisted');
    }
    check('dispatch refuses after allowlist removal (not_allowlisted)',
      refused23);
    await allow(uid(23));
  }
  await setMode('test_only'); // leave harness in its usual mode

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
