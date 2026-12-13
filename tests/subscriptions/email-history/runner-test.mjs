import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {runQualification,channel} from './runner.mjs';
const now=Date.parse('2026-12-13T12:30:00Z'),origin='https://axlfbhiedcrefyffmfvs.supabase.co';
const accounts=Object.fromEntries(['A','B','C'].map((a,i)=>[a,{id:`00000000-0000-4000-8000-00000000000${i+1}`,email:`solapath-qualification-v2-a17-${a.toLowerCase()}@example.invalid`,password:`SYNTHETIC_ONLY_PASSWORD_${a}`} ]));
const config={projectRef:'axlfbhiedcrefyffmfvs',installationVerified:true,packetSha256:JSON.parse(readFileSync(new URL('./install-manifest.json',import.meta.url))).querySha256,sourceCommit:'a'.repeat(40),reviewedCommit:'a'.repeat(40),branch:'codex/a17-email-history-export',allowLive:'STAGING_EMAIL_HISTORY_QUALIFICATION',checkedAt:new Date(now).toISOString(),sessions:0};
function provider({badExport=false,revokedAccepted=false}={}) {
 const active=new Set(),calls=[];
 const token=a=>[Buffer.from(JSON.stringify({alg:'ES256'})).toString('base64url'),Buffer.from(JSON.stringify({iss:origin+'/auth/v1',aud:'authenticated',role:'authenticated',aal:'aal1',sub:accounts[a].id,session_id:'11111111-1111-4111-8111-111111111111',exp:now/1000+3600})).toString('base64url'),'synthetic'].join('.');
 const respond=(status,data)=>new Response(status===204?null:JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 return {calls,active,fetchImpl:async(url,opts)=>{
  calls.push({url,method:opts.method});const path=new URL(url).pathname;const body=opts.body?JSON.parse(opts.body):{};
  let a=Object.keys(accounts).find(k=>opts.headers.authorization==='Bearer '+token(k));
  if(path==='/auth/v1/token'){a=Object.keys(accounts).find(k=>accounts[k].email===body.email);active.add(a);return respond(200,{access_token:token(a),user:{id:accounts[a].id},token_type:'bearer'});}
  if(path==='/auth/v1/user')return respond(200,{id:accounts[a].id,email:accounts[a].email});
  if(path==='/auth/v1/logout'){active.delete(a);return respond(204);}
  if(!a||(!active.has(a)&&!revokedAccepted))return respond(403,{code:'42501'});
  if(body.profile_id)return respond(404,{code:'PGRST202'});
  return respond(200,badExport?{secret:'DO_NOT_LOG'}:{schema_version:1,
   communication_email_enrollments:a==='C'?[]:[{enrolled_at:'2026-12-01T12:00:00+00:00',revoked_at:a==='B'?'2026-12-02T12:00:00+00:00':null}],
   communication_email_unsubscribe_tests:a==='C'?[]:[{issued_at:'2026-12-01T12:00:00+00:00',expires_at:'2026-12-03T12:00:00+00:00',used_at:a==='B'?'2026-12-02T12:00:00+00:00':null}]});
 }};
}
test('all 16 synthetic client checks pass with signout and sanitized receipt',async()=>{
 const p=provider();const result=await runQualification({config,accounts,fetchImpl:p.fetchImpl,now:()=>now});
 assert.equal(result.status,'client_checks_passed_postcheck_pending');assert.equal(result.cases.length,16);assert.ok(result.cases.every(c=>c.pass));assert.equal(p.active.size,0);assert.equal(result.hostedAuthEstablished,false);
 assert.doesNotMatch(JSON.stringify(result),/PASSWORD|access_token|@example|00000000/);
});
test('wrong target, stale preflight, unverified install and source mismatch make zero requests',async()=>{
 for(const patch of [{projectRef:'tmdozaxdvammarxsxjai'},{checkedAt:'2026-12-12T00:00:00Z'},{installationVerified:false},{reviewedCommit:'b'.repeat(40)}]){
 const p=provider();assert.equal((await runQualification({config:{...config,...patch},accounts,fetchImpl:p.fetchImpl,now:()=>now})).status,'blocked');assert.equal(p.calls.length,0);
 }
});
test('bad export and accepted revoked bearer fail without skipping cleanup',async()=>{
 for(const options of [{badExport:true},{revokedAccepted:true}]){const p=provider(options);const r=await runQualification({config,accounts,fetchImpl:p.fetchImpl,now:()=>now});assert.equal(r.status,'failed');assert.equal(p.active.size,0);assert.doesNotMatch(JSON.stringify(r),/DO_NOT_LOG/);}
});
test('transport blocks unapproved routes before networking',async()=>{
 let calls=0;const c=channel({fetchImpl:async()=>{calls++;throw Error('not reached');},now:()=>now});
 for(const path of ['/auth/v1/admin/users','/auth/v1/token?grant_type=refresh_token','/rest/v1/communication_preferences'])await assert.rejects(c.request(path));assert.equal(calls,0);
});
