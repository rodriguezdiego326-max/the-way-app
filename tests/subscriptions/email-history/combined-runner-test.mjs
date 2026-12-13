import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {existingV5,INPUT} from '../staging-export/community/hosted-offline-fixture.mjs';
import {sqlProvider} from '../staging-export/personal/offline-provider.mjs';
import {sessionId} from '../staging-export/hosted/offline-fixture.mjs';
import {buildCommunityHostedPacket} from '../../../scripts/prepare-staging-community-hosted.mjs';
import {buildFormerHouseholdHostedPacket} from '../../../scripts/prepare-staging-former-household-hosted.mjs';
import {allowFormerHouseholdRoute,RPC,PRIVATE_PROBE,ROLE_RPC,transport} from '../staging-export/former-household/transport.mjs';
import {RPC as BILLING_RPC} from '../staging-export/billing/transport.mjs';
import {RPC as PUSH_RPC} from '../staging-export/push/transport.mjs';
import {PROJECT,LABELS,hash} from '../staging-export/hosted/model.mjs';
import {runQualification} from './combined-runner.mjs';
let db,baseline,options,packet;
const source='b'.repeat(40),canary='PRIVATE_CANARY';
const COMMUNITY_RPC='/rest/v1/rpc/export_my_community_records_v1';
before(async()=>{({db,baseline,options}=await existingV5());await db.exec(buildCommunityHostedPacket(INPUT,baseline,source,options).sql);packet=buildFormerHouseholdHostedPacket(INPUT,baseline,source,options);await db.exec(packet.sql);});
after(async()=>await db?.close());
function provider({mutate}={}){
 const original=sqlProvider(db),calls=[];
 async function fetchImpl(url,o){
  const u=new URL(url),token=o.headers.authorization?.slice(7),claims=token?JSON.parse(Buffer.from(token.split('.')[1],'base64url')):null;
  const label=LABELS.find(a=>INPUT.actorIds[a]===claims?.sub),body=o.body?JSON.parse(o.body):undefined;
  const c={path:u.pathname,query:u.searchParams,label,body,method:o.method,headers:o.headers};calls.push(c);let response;
  if(u.pathname==='/rest/v1/rpc/export_my_communication_preferences_v1'){
   const active=claims && (await db.query('select id from auth.sessions where id=$1',[sessionId(label)])).rows.length;
   const rows=(label==='A'?[['email',false],['in_app',false],['push',true]]:label==='B'?[['email',true]]:[]).map(([channel,opted_in])=>({channel,opted_in,updated_at:'2026-12-01T12:00:00+00:00'}));
   const status=!active?403:Object.keys(body).length?404:200;
   response=new Response(JSON.stringify(status===200?{schema_version:1,communication_preferences:rows}:{code:'denied'}),{status,headers:{'content-type':'application/json'}});
  }else if(u.pathname==='/rest/v1/rpc/export_my_communication_email_history_v1'){
   const active=claims&&(await db.query('select id from auth.sessions where id=$1',[sessionId(label)])).rows.length;
   const status=!active?403:Object.keys(body).length?404:200;
   response=new Response(JSON.stringify(status===200?{schema_version:1,
    communication_email_enrollments:label==='C'?[]:[{enrolled_at:'2026-12-01T12:00:00+00:00',revoked_at:label==='B'?'2026-12-02T12:00:00+00:00':null}],
    communication_email_unsubscribe_tests:label==='C'?[]:[{issued_at:'2026-12-01T12:00:00+00:00',expires_at:'2026-12-03T12:00:00+00:00',used_at:label==='B'?'2026-12-02T12:00:00+00:00':null}]}:{code:'denied'}),{status,headers:{'content-type':'application/json'}});
  }else if(u.pathname===PRIVATE_PROBE){
   assert.equal(o.headers['Content-Profile'],'private');assert.deepEqual(body,{});
   // PostgREST routing is simulated here; the live run must prove private-schema denial.
   response=new Response(JSON.stringify({code:'PGRST106',message:canary}),{status:406,headers:{'content-type':'application/json'}});
  }else if([RPC,COMMUNITY_RPC,PUSH_RPC,BILLING_RPC,ROLE_RPC].includes(u.pathname)){
   let data,status=200;
   try{data=await db.transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE '+(claims?'authenticated':'anon'));
    if(claims)await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[claims.sub,JSON.stringify({session_id:sessionId(label)})]);
    const fn=u.pathname===RPC?'export_my_former_household_invitations_v1':u.pathname===COMMUNITY_RPC?'export_my_community_records_v1':u.pathname===BILLING_RPC?'export_my_billing_records_v1':u.pathname===ROLE_RPC?'get_app_admin_role':'export_my_push_records_v1';
    if(Object.keys(body).length)await tx.query('select public.'+fn+'($1::uuid)',[body.p_profile_id]);
    return (await tx.query('select public.'+fn+'() result')).rows[0].result;
   });}catch(e){status=e.code==='42883'?404:claims?403:401;data={code:e.code==='42883'?'PGRST202':e.code,message:canary};}
   response=new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
  }else response=await original.fetchImpl(url,o);
  return mutate?await mutate(c,response)??response:response;
 }
 return {fetchImpl,calls};
}

const accounts=Object.fromEntries(LABELS.map(a=>[a,{id:INPUT.actorIds[a],email:`solapath-qualification-v2-a17-${a.toLowerCase()}@example.invalid`,password:'SYNTHETIC_ONLY_PASSWORD_'+a}]));
function config(){return {projectRef:PROJECT,installationVerified:true,packetSha256:JSON.parse(readFileSync(new URL('./install-manifest.json',import.meta.url))).querySha256,sourceCommit:source,reviewedCommit:source,branch:'codex/a17-email-history-export',allowLive:'STAGING_EMAIL_HISTORY_QUALIFICATION',checkedAt:new Date().toISOString(),sessions:0};}
test('combined runner checks all 72 categories for all three accounts and signs out',async()=>{
 const p=provider();const r=await runQualification({config:config(),accounts,expectedRecords:packet.expected,fetchImpl:p.fetchImpl});
 assert.equal(r.status,'client_checks_passed_postcheck_pending',JSON.stringify(r.cases));assert.equal(r.cases.length,19);assert.ok(r.cases.every(c=>c.pass));await db.exec(packet.verifySql);
});
test('combined wrong value fails while all issued sessions are cleaned up',async()=>{
 const p=provider({mutate:async(c,response)=>{if(c.path===COMMUNITY_RPC&&c.label==='A'){const data=await response.json();data.community_circles[0].name='PRIVATE_CANARY';return new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});}}});
 const r=await runQualification({config:config(),accounts,expectedRecords:packet.expected,fetchImpl:p.fetchImpl});assert.equal(r.status,'failed');assert.ok(r.cases.some(c=>c.name==='A_combined_export_exact_72'&&!c.pass));assert.doesNotMatch(JSON.stringify(r),/PRIVATE_CANARY/);await db.exec(packet.verifySql);
});
