import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite(); let passed=0;
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA private;
CREATE TABLE auth.users(id integer primary key);
CREATE TABLE public.profiles(id integer primary key,onboarding_completed boolean);
CREATE TABLE private.onboarding_reminder_state(user_id integer primary key,status text,consent_active boolean,enrolled_at timestamptz);
CREATE TABLE private.onboarding_reminder_rollout(id integer primary key,mode text);
CREATE TABLE private.onboarding_reminder_test_accounts(user_id integer primary key);
CREATE TABLE private.onboarding_reminder_deliveries(id integer primary key,user_id integer,reminder_stage integer,status text,attempts integer,failure_kind text,next_retry_at timestamptz,lease_expires_at timestamptz,resolved_at timestamptz,unique(user_id,reminder_stage));
CREATE TABLE private.onboarding_reminder_devices(user_id integer,enabled boolean,invalidated_at timestamptz,device_timezone text);
CREATE FUNCTION public.owner_portal_access() RETURNS void LANGUAGE plpgsql AS $$ BEGIN
IF current_setting('test.owner',true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'owner_required'; END IF;
IF current_setting('test.aal',true) IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'mfa_required'; END IF;
END $$;`);
await db.exec(readFileSync(new URL('../docs/owner-onboarding-reminder-eligibility.sql',import.meta.url),'utf8'));
async function denied(msg){await assert.rejects(()=>db.query('select public.owner_onboarding_reminder_eligibility()'),new RegExp(msg)); passed++;}
await denied('owner_required');
await db.exec("SET test.owner='yes'");await denied('mfa_required');await db.exec("SET test.aal='aal2'");
async function result(){return (await db.query('select public.owner_onboarding_reminder_eligibility() r')).rows[0].r;}
let empty=await result();assert.equal(empty.total_accounts,0);assert.equal(Object.values(empty.counts).reduce((a,b)=>a+b,0),0);passed++;
async function reset(){await db.exec(`
TRUNCATE auth.users,public.profiles,private.onboarding_reminder_state,private.onboarding_reminder_devices,private.onboarding_reminder_deliveries,private.onboarding_reminder_rollout,private.onboarding_reminder_test_accounts;
INSERT INTO auth.users VALUES(1);
INSERT INTO private.onboarding_reminder_rollout VALUES(1,'production');
INSERT INTO private.onboarding_reminder_state VALUES(1,'enrolled',true,now()-interval '2 days');
INSERT INTO private.onboarding_reminder_devices SELECT 1,true,NULL,name FROM pg_timezone_names WHERE extract(hour from now() at time zone name) BETWEEN 16 AND 19 LIMIT 1;`);}
async function check(reason,setup=''){await reset();await db.exec(setup);let r=await result();assert.equal(r.total_accounts,1);assert.equal(r.counts[reason],1,reason);assert.equal(Object.values(r.counts).reduce((a,b)=>a+b,0),1);passed++;console.log('PASS',reason);}
await check('ready');
await check('not_enrolled','DELETE FROM private.onboarding_reminder_state');
await check('completed',"INSERT INTO public.profiles VALUES(1,true)");
await check('completed',"UPDATE private.onboarding_reminder_state SET status='completed'");
await check('consent_inactive',"UPDATE private.onboarding_reminder_state SET consent_active=false");
await check('needs_review',"UPDATE private.onboarding_reminder_state SET enrolled_at=NULL");
await check('rollout_disabled',"DELETE FROM private.onboarding_reminder_rollout");
await check('rollout_disabled',"UPDATE private.onboarding_reminder_rollout SET mode='disabled'; INSERT INTO private.onboarding_reminder_test_accounts VALUES(1)");
await check('not_allowlisted',"UPDATE private.onboarding_reminder_rollout SET mode='test_only'");
await check('ready',"UPDATE private.onboarding_reminder_rollout SET mode='test_only'; INSERT INTO private.onboarding_reminder_test_accounts VALUES(1)");
await check('waiting_24h',"UPDATE private.onboarding_reminder_state SET enrolled_at=now()");
await check('no_device',"DELETE FROM private.onboarding_reminder_devices");
await check('unknown_timezone',"UPDATE private.onboarding_reminder_devices SET device_timezone='invalid'");
await check('outside_hours',"UPDATE private.onboarding_reminder_devices SET device_timezone=(SELECT name FROM pg_timezone_names WHERE extract(hour from now() at time zone name) NOT BETWEEN 16 AND 19 LIMIT 1)");
await check('ready',"INSERT INTO private.onboarding_reminder_devices VALUES(1,true,NULL,'invalid')");
const first="INSERT INTO private.onboarding_reminder_deliveries(id,user_id,reminder_stage,status,attempts,resolved_at) VALUES(1,1,1,'accepted',1,now()-interval '8 days');";
await check('ready',first);
await check('waiting_followup',first+"UPDATE private.onboarding_reminder_deliveries SET resolved_at=now()");
await check('waiting_24h',first+"UPDATE private.onboarding_reminder_state SET enrolled_at=now()");
await check('sequence_finished',first+"INSERT INTO private.onboarding_reminder_deliveries(id,user_id,reminder_stage,status,attempts) VALUES(2,1,2,'accepted',1)");
for(const [reason,status,attempts,kind,retry,lease] of [
['retry_limit','unknown',3,'retryable',"now()-interval '1 day'",'NULL'],
['permanent_failure','failed',1,'permanent','NULL','NULL'],
['processing','claimed',3,null,'NULL',"now()+interval '2 minutes'"],
['lease_recovery','claimed',1,null,'NULL',"now()-interval '2 minutes'"],
['retry_delay','unknown',1,'retryable',"now()+interval '5 minutes'",'NULL'],
['ready','failed',1,'retryable',"now()-interval '5 minutes'",'NULL'],
['needs_review','unknown',1,'retryable','NULL','NULL']
]) await check(reason,`INSERT INTO private.onboarding_reminder_deliveries(id,user_id,reminder_stage,status,attempts,failure_kind,next_retry_at,lease_expires_at) VALUES(1,1,1,'${status}',${attempts},${kind?"'"+kind+"'":'NULL'},${retry},${lease})`);
await reset();
await db.exec("INSERT INTO auth.users VALUES(2),(3); INSERT INTO public.profiles VALUES(3,true)");
let r=await result();assert.equal(r.total_accounts,3);assert.equal(r.counts.ready,1);assert.equal(r.counts.not_enrolled,1);assert.equal(r.counts.completed,1);passed++;
let before=await db.query("SELECT (SELECT count(*) FROM private.onboarding_reminder_deliveries) n");await result();assert.deepEqual(await db.query("SELECT (SELECT count(*) FROM private.onboarding_reminder_deliveries) n"),before);passed++;
await db.exec('SET ROLE anon');await denied('permission denied');await db.exec('RESET ROLE;SET ROLE service_role');await denied('permission denied');await db.exec('RESET ROLE;SET ROLE authenticated');assert.equal((await result()).total_accounts,3);passed++;
console.log(passed+' checks passed. Isolated synthetic database only.');await db.close();
