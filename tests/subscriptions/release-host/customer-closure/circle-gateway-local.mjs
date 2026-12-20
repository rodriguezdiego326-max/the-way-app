// Real local Supabase Auth and PostgREST bearer qualification. No live data or
// hosted credentials. Exact forward/restore candidate SQL is pinned and only
// the final rollback changes to commit inside this disposable runner.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import {buildBootstrap} from '../../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {buildDeletionExtension} from '../../../../scripts/assemble-deletion-extension.mjs';

const origin='http://127.0.0.1:54321';
const {GITHUB_ACTIONS,RUNNER_ENVIRONMENT,GITHUB_RUN_ID,API_URL,ANON_KEY,SERVICE_ROLE_KEY}=process.env;
assert.equal(GITHUB_ACTIONS,'true');
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
assert.match(GITHUB_RUN_ID||'',/^\d+$/);
assert.equal(API_URL,origin);
assert.ok(ANON_KEY&&SERVICE_ROLE_KEY);
const db='supabase_db_deletionlocal'+GITHUB_RUN_ID;
const args=['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'];
const sql=input=>execFileSync('docker',args,{input,encoding:'utf8',timeout:45000,stdio:['pipe','pipe','pipe']}).trim();
const sha=s=>createHash('sha256').update(s).digest('hex');
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const forward=read('../review-20261220/circle-guard/forward-review.sql');
const restore=read('../review-20261220/circle-guard/restore-review.sql');
assert.equal(sha(forward),'d996ac9a3bebc9832c50fda39eeb51e37203356e71c46544e12dd179944c5ddd');
assert.equal(sha(restore),'c4ae40f806db7d94307fdfd9986915898b403585766eae86549fc6080ba8d58d');
const ledger=readFileSync(process.argv[2],'utf8');
const bootstrap=buildBootstrap().sql;
const deletion=buildDeletionExtension({withTranslation:true});
assert.equal(sha(ledger),'5dc3cbdd12d59c895a13a100a8a39be26f290e1319412f192241aa1998d111ce');
assert.equal(sha(bootstrap),'7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a');
assert.equal(deletion.sha256,'cc07501a4f241100ad4b5a1afe8634faf4177f496ff63b2c63a29b87f02db12e');
const baseBodies=[...forward.matchAll(/p\.prosrc=\$live\$([\s\S]*?)\$live\$/g)].map(m=>m[1]);
assert.equal(baseBodies.length,2);
const names=['preview_circle_invitation','accept_circle_invitation'];
const original=names.map((n,i)=>`create function public.${n}(p_code text) returns jsonb language plpgsql security definer set search_path='' as $live$${baseBodies[i]}$live$;
 revoke all on function public.${n}(text) from public,anon,authenticated,service_role;
 grant execute on function public.${n}(text) to authenticated,service_role;`).join('\n');
assert.equal(sql('select count(*) from auth.users'),'0');
sql(['begin;',bootstrap,ledger,deletion.sql,original,"notify pgrst,'reload schema';commit;"].join('\n'));
assert.equal(sql('select public.billing_release_enabled()'),'f');
const applyLocal=s=>{
 assert.match(s,/^--[\s\S]*\nbegin;[\s\S]*\nrollback;\s*$/);
 const changed=s.replace(/\nrollback;\s*$/,'\ncommit;\n');
 assert.notEqual(s,changed);sql(changed);
};
sql(forward); // exact preflight + candidate + postflight then rollback
assert.equal(sql("select md5(prosrc) from pg_proc where oid='public.preview_circle_invitation(text)'::regprocedure"),'cd25f261997a401ae0dd5b1f1e19f471');
const client=(key=ANON_KEY)=>createClient(origin,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
const admin=client(SERVICE_ROLE_KEY);
const ok=(v,label)=>{assert.ok(!v.error,label);return v.data;};
const id=v=>{assert.match(v,/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);return "'"+v+"'"};
const code=v=>{assert.match(v,/^[0-9a-f]{24}$/);return "'"+v+"'"};
const users=[];
const login=async user=>{
 const c=client();const {session}=ok(await c.auth.signInWithPassword(user.credentials),'local sign-in');
 assert.ok(session?.access_token);
 const jwt=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));
 assert.equal(jwt.sub,user.id);assert.match(jwt.session_id,/^[0-9a-f-]{36}$/);
 assert.equal(sql(`select count(*) from auth.sessions where id=${id(jwt.session_id)} and user_id=${id(user.id)}`),'1');
 return {c,token:session.access_token,sid:jwt.session_id,user};
};
const add=async label=>{
 const credentials={email:label+'-'+randomBytes(5).toString('hex')+'@example.invalid',password:randomBytes(24).toString('hex')};
 const {user}=ok(await admin.auth.admin.createUser({...credentials,email_confirm:true}),'local create user');
 const record={id:user.id,credentials};users.push(record);
 sql(`insert into public.profiles(id,display_name) values(${id(record.id)},'Synthetic');`);
 return record;
};
const fixture=(owner,survivor,flags={})=>{
 const circle=randomUUID(),invite=randomUUID(),value=randomBytes(12).toString('hex');
 sql(`begin;
 insert into public.circles(id,name,circle_type,description,owner_profile_id) values(${id(circle)},'Synthetic Circle','Other','Fixture only',${id(owner.id)});
 ${flags.ownerMissing?'':`insert into public.circle_members(circle_id,profile_id,role) values(${id(circle)},${id(owner.id)},'OWNER');`}
 insert into public.circle_members(circle_id,profile_id,role) values(${id(circle)},${id(survivor.id)},'MEMBER');
 insert into public.circle_invitations(id,circle_id,invited_by_profile_id,invite_code,expires_at,revoked_at)
 values(${id(invite)},${id(circle)},${id(owner.id)},${code(value)},clock_timestamp()+interval '${flags.expired?'-1':'20'} minutes',${flags.revoked?'clock_timestamp()':'null'});
 commit;`);
 return {circle,invite,code:value,survivor};
};
const rpc=async (token,name,value,apiKey=ANON_KEY)=>{
 const r=await fetch(origin+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:apiKey,
  ...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},
  body:JSON.stringify({p_code:value}),signal:AbortSignal.timeout(8000)});
 let body;try{body=await r.json();}catch{body=null;}
 return {http:r.status,body};
};
let passes=0;
const status=async(label,a,name,f,expected)=>{
 const r=await rpc(a.token,name,f.code);
 assert.equal(r.http,200,label+' HTTP');assert.equal(r.body?.status,expected,label);
 if(['invalid','used','expired','revoked'].includes(expected))assert.deepEqual(r.body,{status:expected},label+' must not disclose metadata');
 if(expected==='joined')assert.equal(r.body.circle_id,f.circle,label+' circle binding');
 if(expected==='valid')assert.equal(r.body.circle_name,'Synthetic Circle',label+' metadata');
 console.log('PASS '+label);passes++;return r.body;
};
const deny=async(label,token,name,f,key)=>{
 const r=await rpc(token,name,f.code,key);
 assert.ok([401,403,404].includes(r.http),label+' should be gateway/RPC denied');
 assert.equal(r.body?.circle_name,undefined,label+' no metadata');
 assert.equal(r.body?.circle_id,undefined,label+' no circle ID');
 console.log('PASS '+label);passes++;
};
const unchanged=f=>{
 assert.equal(sql(`select count(*) from public.circle_invitations where id=${id(f.invite)} and accepted_at is null`),'1');
 assert.equal(sql(`select count(*) from public.circle_members where circle_id=${id(f.circle)} and role='MEMBER'`),'1');
};
await delay(2000);
const owner=await add('owner'),survivor=await add('survivor'),joiner=await add('joiner'),other=await add('other'),missingProfile=await add('missing');
const j1=await login(joiner),j2=await login(joiner),o=await login(other),removed=await login(missingProfile);
const active=fixture(owner,survivor),staleFixture=fixture(owner,survivor),ownerless=fixture(owner,survivor,{ownerMissing:true});
const revoked=fixture(owner,survivor,{revoked:true}),expired=fixture(owner,survivor,{expired:true});
const timeout=fixture(owner,survivor),noProfile=fixture(owner,survivor),banned=fixture(owner,survivor);
const secondOwner=await add('second-owner');
const ownerBanned=fixture(secondOwner,survivor);
ok(await j1.c.auth.signOut({scope:'local'}),'local sign-out');
assert.equal(sql(`select count(*) from auth.sessions where id=${id(j1.sid)}`),'0');
assert.equal(sql(`select count(*) from auth.sessions where id=${id(j2.sid)}`),'1');
await status('original RPC reproduces stale signed bearer metadata exposure',j1,names[0],staleFixture,'valid');
await status('original RPC reproduces missing owner metadata exposure',j2,names[0],ownerless,'valid');
applyLocal(forward);sql("notify pgrst,'reload schema';");await delay(1000);
await deny('anonymous preview blocked',null,names[0],active);
await deny('anonymous accept blocked',null,names[1],active);
await deny('service role with no user/session preview blocked',SERVICE_ROLE_KEY,names[0],active,SERVICE_ROLE_KEY);
await deny('service role with no user/session accept blocked',SERVICE_ROLE_KEY,names[1],active,SERVICE_ROLE_KEY);
const forged=j2.token.split('.');forged[2]=(forged[2][0]==='A'?'B':'A')+forged[2].slice(1);
await deny('tampered signed bearer rejected',forged.join('.'),names[0],active);
await status('signed-out bearer preview no metadata',j1,names[0],staleFixture,'invalid');
await status('signed-out bearer cannot redeem',j1,names[1],staleFixture,'invalid');unchanged(staleFixture);
await status('same user independent active session preview',j2,names[0],active,'valid');
await status('same user independent active session joins',j2,names[1],active,'joined');
await status('same session repeat is idempotent',j2,names[1],active,'already_member');
await status('other real account cannot replay',o,names[1],active,'used');
assert.equal(sql(`select count(*) from public.circle_invitations where id=${id(active.invite)} and accepted_by_profile_id=${id(joiner.id)}`),'1');
assert.equal(sql(`select count(*) from public.circle_members where circle_id=${id(active.circle)} and profile_id in(${id(joiner.id)},${id(other.id)})`),'1');
await status('ownerless preview redacted',j2,names[0],ownerless,'invalid');
await status('ownerless accept refused',j2,names[1],ownerless,'invalid');unchanged(ownerless);
await status('expired invitation preview',j2,names[0],expired,'expired');
await status('expired invitation accept',j2,names[1],expired,'expired');unchanged(expired);
await status('revoked invitation preview',j2,names[0],revoked,'revoked');
await status('revoked invitation accept',j2,names[1],revoked,'revoked');unchanged(revoked);
sql(`update auth.sessions set not_after=clock_timestamp()-interval '1 second' where id=${id(o.sid)}`);
await status('signed bearer with elapsed session deadline preview',o,names[0],timeout,'invalid');
await status('signed bearer with elapsed session deadline accept',o,names[1],timeout,'invalid');unchanged(timeout);
sql(`delete from public.profiles where id=${id(missingProfile.id)}`);
await status('profile missing while Auth remains preview',removed,names[0],noProfile,'invalid');
await status('profile missing while Auth remains accept',removed,names[1],noProfile,'invalid');unchanged(noProfile);
const activeOther=await login(other);
sql(`update auth.users set banned_until=clock_timestamp()+interval '20 minutes' where id=${id(other.id)}`);
await status('banned caller preview',activeOther,names[0],banned,'invalid');
await status('banned caller accept',activeOther,names[1],banned,'invalid');unchanged(banned);
sql(`update auth.users set banned_until=clock_timestamp()+interval '20 minutes' where id=${id(secondOwner.id)}`);
await status('banned owner preview',j2,names[0],ownerBanned,'invalid');
await status('banned owner accept',j2,names[1],ownerBanned,'invalid');unchanged(ownerBanned);
// The test fixture keeps direct tables more restrictive than deployed ACLs;
// permission parity for all other production tables is not asserted.
for(const name of ['circles','circle_members','circle_invitations']){
 const r=await fetch(origin+'/rest/v1/'+name+'?select=id',{headers:{apikey:ANON_KEY,Authorization:'Bearer '+j2.token},signal:AbortSignal.timeout(8000)});
 assert.ok([401,403,404].includes(r.status),'direct table blocked '+name);passes++;console.log('PASS private fixture direct table denied '+name);
}
assert.equal(sql("select count(*) from public.circle_invitations where accepted_at is not null"),'1');
assert.equal(sql("select count(*) from public.circles c where exists(select 1 from public.circle_members m where m.circle_id=c.id and m.profile_id="+id(survivor.id)+" and m.role='MEMBER')"),'9');
assert.equal(sql('select public.billing_release_enabled()'),'f');
assert.equal(sql("select count(*) from pg_class where oid in('public.circles'::regclass,'public.circle_members'::regclass,'public.circle_invitations'::regclass) and relrowsecurity"),'3');
sql(restore); // verify exact candidate restore/rollback
applyLocal(restore);
assert.equal(sql("select md5(prosrc) from pg_proc where oid='public.preview_circle_invitation(text)'::regprocedure"),'cd25f261997a401ae0dd5b1f1e19f471');
assert.equal(sql("select md5(prosrc) from pg_proc where oid='public.accept_circle_invitation(text)'::regprocedure"),'bd4a9faee27894bca7a788ed02e74f61');
await status('exact original restoration confirmed against local stale bearer',j1,names[0],staleFixture,'valid');
console.log('PASS '+passes+' actual Auth/gateway observations, one accepted invitation, nine survivors, three RLS tables, source-exact restoration; shell removes entire disposable stack');
