// Real Auth and HTTP, disposable local accounts only. No live service settings.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import {buildBootstrap} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {buildDeletionExtension} from '../../../scripts/assemble-deletion-extension.mjs';
import {rateDDL} from './staging-ask-rate.mjs';

const origin='http://127.0.0.1:54321';
const {API_URL,ANON_KEY,SERVICE_ROLE_KEY,GITHUB_RUN_ID,RUNNER_ENVIRONMENT}=process.env;
assert.equal(API_URL,origin);
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
assert.match(GITHUB_RUN_ID,/^\d+$/);
assert.ok(ANON_KEY&&SERVICE_ROLE_KEY);
const sql=input=>execFileSync('docker',['exec','-i','supabase_db_deletionlocal'+GITHUB_RUN_ID,
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
 {input,encoding:'utf8',timeout:30000}).trim();
const candidate=readFileSync(process.argv[2],'utf8');
const bootstrap=buildBootstrap().sql;
const deletion=buildDeletionExtension({withTranslation:true});
const sha=s=>createHash('sha256').update(s).digest('hex');
assert.equal(sha(candidate),'5dc3cbdd12d59c895a13a100a8a39be26f290e1319412f192241aa1998d111ce');
assert.equal(sha(bootstrap),'7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a');
assert.equal(deletion.sha256,'cc07501a4f241100ad4b5a1afe8634faf4177f496ff63b2c63a29b87f02db12e');
sql(['begin;',bootstrap,candidate,deletion.sql,
 'alter table public.rate_limit_buckets rename to historical_buckets;',rateDDL,
 "notify pgrst,'reload schema';commit;"].join('\n'));
assert.equal(sql('select public.billing_release_enabled()'),'f');
console.log('PASS verified bootstrap, current ledger, deletion RPC and current Ask counter installed');
await delay(2000);
const client=(key=ANON_KEY)=>createClient(origin,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
const admin=client(SERVICE_ROLE_KEY);
const ok=({error,data},action)=>{if(error)throw Error(action+' failed, status '+error.status);return data};
async function login(credentials){
 const c=client();
 const {session}=ok(await c.auth.signInWithPassword(credentials),'local login');
 return {c,token:session.access_token};
}
async function create(mark){
 const credentials={email:crypto.randomUUID()+'@example.invalid',password:randomBytes(30).toString('hex')};
 const {user:{id}}=ok(await admin.auth.admin.createUser({...credentials,email_confirm:true,
  app_metadata:mark?{solapath_fixture:'deletion-v1'}:{}}),'create');
 assert.match(id,/^[a-f0-9-]{36}$/);
 sql(`insert into public.profiles(id,display_name) values('${id}','Test');
 insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at) values('${id}','intelligence',17.123456,now());
 insert into billing_candidate.daily_usage values('${id}',current_date,'ask',2);
 insert into public.ai_usage_log(session_id,provider,model) values('${id}','test','fixture');
 insert into public.ai_usage_log(user_id,provider,model) values('${id}','test','fixture');`);
 return {id,credentials,...await login(credentials)};
}
const account=await create(true),peer=await create(false),other=await login(account.credentials);
const state=id=>sql(`select (select count(*) from auth.users where id='${id}'),
 (select count(*) from auth.sessions where user_id='${id}'),
 (select count(*) from public.profiles where id='${id}'),
 (select count(*) from public.rate_limit_buckets where profile_id='${id}'),
 (select count(*) from public.ai_usage_log where user_id='${id}' or session_id='${id}'),
 (select count(*) from billing_candidate.daily_usage where account_id='${id}')`);
const audits=()=>Number(sql('select count(*) from public.account_deletion_audit'));
const intact='1|2|1|1|2|1';
const peerIntact=()=>assert.equal(state(peer.id),'1|1|1|1|2|1');
assert.equal(state(account.id),intact);
async function invoke(token,status,step){
 const r=await fetch(origin+'/functions/v1/delete-account',{method:'POST',redirect:'error',
  headers:{apikey:ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({appVersion:'local-fixture',userId:peer.id}),signal:AbortSignal.timeout(20000)});
 assert.equal(r.status,status,'delete HTTP '+r.status+', expected '+status);
 const result=await r.json();
 assert.ok(!JSON.stringify(result).includes(peer.id)&&!JSON.stringify(result).includes(account.id));
 if(status===200)assert.deepEqual(result,{ok:true});
 else if(step)assert.deepEqual(result,{ok:false,error:'deletion_failed',step});
 peerIntact();
}
await invoke(peer.token,401);
ok(await other.c.auth.signOut({scope:'local'}),'sign out');
await invoke(other.token,401);
assert.equal(state(account.id),'1|1|1|1|2|1');
assert.equal(audits(),0);
console.log('PASS unmarked caller and ended session rejected without deletion');
const second=await login(account.credentials);
assert.equal(state(account.id),intact);
sql(`create function private.stop_audit() returns trigger language plpgsql as $$begin raise exception 'fixture';end$$;
 create trigger stop_audit before insert on public.account_deletion_audit for each row execute function private.stop_audit();`);
await invoke(account.token,500,'data');
assert.equal(state(account.id),intact);
assert.equal(audits(),0);
console.log('PASS late app-data error rolls back profiles, counters and legacy logs');
sql(`drop trigger stop_audit on public.account_deletion_audit;
 create table private.local_hold(id uuid references auth.users(id) on delete restrict);
 insert into private.local_hold values('${account.id}');`);
await invoke(account.token,500,'auth');
assert.equal(state(account.id),'1|2|0|0|0|1');
assert.equal(audits(),1);
console.log('PASS Auth interruption leaves daily quota tied to the remaining Auth identity');
sql('drop table private.local_hold');
await invoke(second.token,200);
assert.equal(state(account.id),'0|0|0|0|0|0');
assert.equal(audits(),2);
await invoke(account.token,401);
await invoke(second.token,401);
assert.equal(audits(),2);
ok(await peer.c.auth.getUser(),'unrelated account still signed in');
assert.equal(sql('select public.billing_release_enabled()'),'f');
console.log('PASS retry on second session, daily quota erased, both sessions ended, unrelated account preserved');
