import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite(); let checks=0;
const sql=async(q,p=[]) => (await db.query(q,p)).rows;
const check=(v,w)=>{assert.deepEqual(v,w);checks++};
const deny=async(q,msg)=>{await assert.rejects(()=>sql(q),new RegExp(msg));checks++};
await db.exec(`CREATE SCHEMA auth;CREATE SCHEMA private;CREATE SCHEMA net;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE TABLE auth.users(id uuid PRIMARY KEY); INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
CREATE FUNCTION public.owner_portal_access() RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'owner_required'; END IF; IF current_setting('test.aal',true) IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'mfa_required'; END IF; END $$;
CREATE TABLE private.onboarding_reminder_rollout(id int,mode text);INSERT INTO private.onboarding_reminder_rollout VALUES(1,'disabled');
CREATE TABLE private.calls(n int); INSERT INTO private.calls VALUES(0);
CREATE FUNCTION private.enqueue_onboarding_reminder_tick() RETURNS bigint LANGUAGE plpgsql AS $$DECLARE n1 int; BEGIN UPDATE private.calls SET n=n+1 RETURNING n INTO n1;RETURN n1;END$$;
CREATE TABLE net._http_response(id bigint,status_code int,timed_out boolean,content text);`);
await db.exec(readFileSync(new URL('../supabase/migrations/20261203074000_owner_onboarding_reminder_controls.sql',import.meta.url),'utf8'));
const k1='10000000-0000-4000-8000-000000000001',k2='10000000-0000-4000-8000-000000000002';
const req=(k)=>sql('select public.owner_request_onboarding_reminders($1) r',[k]).then(r=>r[0].r);
const status=(k)=>sql('select public.owner_get_onboarding_reminder_request($1) r',[k]).then(r=>r[0].r);
await deny('select public.owner_request_onboarding_reminders(null)','owner_required');
await db.exec("SET test.uid='00000000-0000-4000-8000-000000000001'");
await deny('select public.owner_request_onboarding_reminders(null)','mfa_required');
await db.exec("SET test.aal='aal2'");
await deny('select public.owner_request_onboarding_reminders(null)','request_key_required');
for(const mode of ['disabled','test_only',null]){
 await sql('UPDATE private.onboarding_reminder_rollout SET mode=$1',[mode]);
 await assert.rejects(()=>req(k1),/reminders_not_in_production/);checks++;
}
check((await sql('select n from private.calls'))[0].n,0);
await db.exec("UPDATE private.onboarding_reminder_rollout SET mode='production'");
check((await req(k1)).status,'queued');check((await req(k1)).status,'already_queued');check((await sql('select n from private.calls'))[0].n,1);
check((await req(k2)).status,'rate_limited');check((await status(k1)).status,'pending');check((await status(k2)).status,'not_found');
await db.exec("SET test.uid='00000000-0000-4000-8000-000000000002'");
await assert.rejects(()=>req(k1),/request_not_found/);checks++;check((await status(k1)).status,'not_found');
await db.exec("SET test.uid='00000000-0000-4000-8000-000000000001';UPDATE private.owner_onboarding_reminder_requests SET requested_at=now()-interval '6 minutes'");
check((await status(k1)).status,'unknown');check((await req(k2)).status,'queued');
const good={ok:true,status:'dispatched',claimed:0,authorized:0,accepted:0,failed:0,unknown:0,recording_failures:0,secret:'must not return'};
await sql('INSERT INTO net._http_response VALUES(1,200,false,$1)',[JSON.stringify(good)]);
let result=await status(k1);check(result.status,'completed');check(Object.keys(result).sort(),['counts','sender_status','status']);check(Object.keys(result.counts).length,6);
for(const body of ['garbage','null','{}',JSON.stringify({...good,accepted:-1}),JSON.stringify({...good,accepted:1.5}),JSON.stringify({...good,accepted:201}),JSON.stringify({...good,accepted:'0'}),JSON.stringify({...good,status:'unexpected'}),JSON.stringify({...good,ok:false})]){
 await sql('UPDATE net._http_response SET content=$1',[body]);check((await status(k1)).status,'unknown');
}
await sql('UPDATE net._http_response SET content=$1,timed_out=true',[JSON.stringify(good)]);check((await status(k1)).status,'unknown');
await db.exec('UPDATE net._http_response SET timed_out=false,status_code=500');check((await status(k1)).status,'unknown');
for(const role of ['anon','authenticated','service_role']) check((await sql(`SELECT has_table_privilege('${role}','private.owner_onboarding_reminder_requests','SELECT') p`))[0].p,false);
for(const role of ['anon','service_role']) check((await sql(`SELECT has_function_privilege('${role}','public.owner_request_onboarding_reminders(uuid)','EXECUTE') p`))[0].p,false);
check((await sql("SELECT has_function_privilege('authenticated','public.owner_request_onboarding_reminders(uuid)','EXECUTE') p"))[0].p,true);
console.log(`${checks} isolated checks passed. Stub gate/transport; sequential only, no live sends.`); await db.close();
