// Isolated PostgreSQL (PGlite), synthetic accounts only. No live database,
// credentials, notifications, or true simultaneous-session claims.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
let checks = 0;
const eq = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; console.log('PASS: ' + label); };
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const INSTALL = '33333333-3333-4333-8333-333333333333';
const TOKEN = 'a'.repeat(64);
const q = async (sql, args) => (await db.query(sql, args)).rows;
const identity = id => q("SELECT set_config('test.uid', $1, false)", [id ?? '']);
const params = () => [INSTALL, TOKEN, 'production', 198, 'America/Chicago', 'en'];
const rpc = async (name, args = params()) => (await q(`SELECT public.${name}($1,$2,$3,$4,$5,$6) AS result`, args))[0].result;
const refresh = args => rpc('refresh_onboarding_reminder_device', args);
const enroll = () => rpc('enroll_onboarding_reminder');
const state = async () => (await q('SELECT * FROM private.onboarding_reminder_state WHERE user_id=$1', [A]))[0];
const devices = () => q('SELECT * FROM private.onboarding_reminder_devices ORDER BY user_id, environment');
const allData = () => q(`SELECT
 (SELECT jsonb_agg(s ORDER BY user_id) FROM private.onboarding_reminder_state s) AS states,
 (SELECT jsonb_agg(d ORDER BY id) FROM private.onboarding_reminder_devices d) AS devices,
 (SELECT jsonb_agg(d ORDER BY id) FROM private.onboarding_reminder_deliveries d) AS deliveries`);
const functionDefinitions = () => q(`SELECT p.oid::regprocedure::text AS name, pg_get_functiondef(p.oid) AS definition, p.proacl::text AS acl
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.proname LIKE '%onboarding_reminder%' AND p.proname <> 'refresh_onboarding_reminder_device'
 ORDER BY 1`);
try {
 await db.exec(`
 CREATE SCHEMA private; CREATE SCHEMA auth;
 CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
 CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE TABLE public.profiles(id uuid PRIMARY KEY, onboarding_completed boolean DEFAULT false);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.uid', true), '')::uuid$$;
 GRANT USAGE ON SCHEMA auth TO authenticated;
 `);
 await q('INSERT INTO auth.users VALUES ($1),($2)', [A, B]);
 for (const file of [
   'supabase/migrations/20261202072839_20261202090000_onboarding_reminder_foundation.sql.sql',
   'supabase/migrations/20261202072940_20261202090500_onboarding_reminder_rollout_seed.sql.sql',
   'supabase/migrations/20261202082123_20261202090000_onboarding_reminder_reconciliation.sql',
 ]) await db.exec(fs.readFileSync(file, 'utf8'));
 const definitions = await functionDefinitions();
 await db.exec(fs.readFileSync('docs/onboarding-reminder-device-refresh-migration.sql', 'utf8'));
 eq(await functionDefinitions(), definitions, 'existing reminder definitions and ACLs unchanged');
 eq((await q('SELECT mode FROM private.onboarding_reminder_rollout WHERE id=1'))[0].mode, 'disabled', 'rollout unchanged');
 await identity(null);
 await assert.rejects(refresh(), /not_authenticated/); checks++; console.log('PASS: missing session denied');
 await identity(A);
 eq(await refresh(), 'not_enrolled', 'refresh does not enroll a new account');
 eq((await q('SELECT count(*)::integer AS n FROM private.onboarding_reminder_state'))[0].n, 0, 'no state row created');
 eq(await devices(), [], 'no device row created');
 eq(await enroll(), 'enrolled', 'explicit enrollment baseline');
 const before = await state();
 const priorDevice = (await devices())[0];
 const rotated = params(); rotated[1] = 'b'.repeat(64); rotated[5] = 'es';
 eq(await refresh(rotated), 'refreshed', 'existing active device rotates');
 const after = await state(), device = (await devices())[0];
 eq([after.consent_active, after.status, after.enrolled_at, after.withdrawn_at], [before.consent_active, before.status, before.enrolled_at, before.withdrawn_at], 'consent, status, and clock preserved');
 eq(after.app_language, 'es', 'active refresh updates language');
 eq([device.token, device.registration_version], [rotated[1], priorDevice.registration_version + 1], 'token version increments');
 const invalidZone = params(); invalidZone[4] = 'not-a-zone';
 await refresh(invalidZone);
 eq((await devices())[0].device_timezone, null, 'invalid timezone defers reminders');
 const otherEnv = params(); otherEnv[2] = 'sandbox';
 eq(await refresh(otherEnv), 'device_inactive', 'no automatic registration in another environment');
 eq((await devices()).length, 1, 'refresh never inserts a device');
 await q('SELECT public.withdraw_onboarding_reminder()');
 const withdrawn = await allData();
 eq(await refresh(rotated), 'not_enrolled', 'stale refresh after withdrawal refused');
 eq(await allData(), withdrawn, 'withdrawn account and device unchanged');
 await enroll();
 await q('SELECT public.deregister_onboarding_reminder_device($1)', [INSTALL]);
 const deregistered = await allData();
 eq(await refresh(), 'device_inactive', 'stale refresh cannot undo device deregistration');
 eq(await allData(), deregistered, 'deregistered device unchanged');
 await enroll();
 await identity(B); await enroll();
 await identity(A);
 const switched = await allData();
 eq(await refresh(), 'device_inactive', 'old account refresh cannot reclaim switched installation');
 eq(await allData(), switched, 'other account registration remains untouched');
 await enroll();
 await q('INSERT INTO public.profiles(id,onboarding_completed) VALUES($1,true)', [A]);
 const completed = await allData();
 eq(await refresh(), 'completed', 'profile completion blocks refresh immediately');
 eq(await allData(), completed, 'completed profile causes no reminder writes');
 await q('DELETE FROM public.profiles WHERE id=$1', [A]);
 await q("UPDATE private.onboarding_reminder_state SET status='completed' WHERE user_id=$1", [A]);
 eq(await refresh(), 'completed', 'terminal reminder state also blocks refresh');
 for (const [index, value, message] of [
   [0, null, 'invalid_installation'], [1, 'short', 'invalid_token'],
   [1, 'g'.repeat(64), 'invalid_token'], [1, 'a'.repeat(256), 'invalid_token'],
   [2, 'staging', 'invalid_environment'], [3, 0, 'invalid_build'], [3, 100001, 'invalid_build'],
 ]) {
   const args = params(); args[index] = value;
   await assert.rejects(refresh(args), new RegExp(message)); checks++; console.log('PASS: ' + message);
 }
 const signature = 'public.refresh_onboarding_reminder_device(uuid,text,text,integer,text,text)';
 for (const role of ['anon','service_role','authenticated']) {
   eq((await q('SELECT has_function_privilege($1,$2,\'EXECUTE\') AS allowed', [role, signature]))[0].allowed, role==='authenticated', role+' function ACL');
 }
 eq((await q(`SELECT count(*)::integer AS n FROM pg_proc p, LATERAL aclexplode(p.proacl) a WHERE p.oid=$1::regprocedure AND a.grantee=0`, [signature]))[0].n, 0, 'PUBLIC denied');
 await db.exec('SET ROLE anon');
 await assert.rejects(refresh(), /permission denied/); checks++; console.log('PASS: local anon call denied');
 await db.exec('RESET ROLE; SET ROLE authenticated');
 eq(await refresh(), 'completed', 'local authenticated role reaches own-account guard');
 await db.exec('RESET ROLE');
 eq((await q(`SELECT count(*)::integer AS n FROM information_schema.role_table_grants WHERE table_schema='private' AND grantee IN ('anon','authenticated','service_role','PUBLIC')`))[0].n, 0, 'no private table grants introduced');
 eq(await functionDefinitions(), definitions, 'existing functions unchanged after all probes');
 console.log(`RESULT: ${checks} PASS / 0 FAIL (isolated PGlite; sequential only)`);
} finally { await db.close(); }
