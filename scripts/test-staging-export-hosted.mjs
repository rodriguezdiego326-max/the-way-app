import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildHostedPacket,writePacket} from './prepare-staging-export-hosted.mjs';
import {qualify,validateReceipt,CASES,validateConfig,matchExport} from './run-staging-export-hosted.mjs';
import {buildFixture,PROJECT,LABELS,EMAILS,ORIGIN,TABLES,sourceIdentity,specs} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {transport,allowRoute,inspectBearer} from '../tests/subscriptions/staging-export/hosted/transport.mjs';
import {strictJson} from '../tests/subscriptions/staging-export/hosted/json.mjs';
import {INPUT,COMMIT,packet,target,openHostedFixture,fakeToken,sqlProvider} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
const config=()=>({projectRef:PROJECT,preflight:{checkedAt:new Date().toISOString(),apiSchemas:['public','graphql_public'],maxRows:1000,
  fixtureValuesVerified:true,controlsDisabled:true,securityNotificationsOff:true,authHooksAbsent:true},accounts:Object.fromEntries(LABELS.map(a=>[a,{email:EMAILS[a],password:'OFFLINE_ONLY_A17_PASSWORD_FOR_'+a}]))});
const env=()=>({SOLAPATH_A17_REVIEWED_SHA:COMMIT,SOLAPATH_A17_ALLOW_LIVE:'I_APPROVE_STAGING_EXPORT_CLIENT_CHECKS',
  SOLAPATH_STAGING_EXPORT_CONFIG_JSON:JSON.stringify(config(),null,2)+'\n'});
const run=options=>qualify({manifest:packet.manifest,env:env(),currentCommit:()=>COMMIT,workingTreeClean:()=>true,...options});
test('deterministic packet covers every one of the 233 allowlisted fields with independent explicit values',()=>{
  assert.deepEqual(buildHostedPacket(INPUT,COMMIT),packet);assert.deepEqual(packet.manifest.sourceIdentity,sourceIdentity());
  assert.equal(Object.values(specs).reduce((n,s)=>n+s.exportKeys.length,0),233);
  assert.deepEqual(Object.values(packet.expected).map(a=>Object.values(a).reduce((n,r)=>n+r.length,0)),[1024,20,16]);
  assert.equal(CASES.length,122);assert.ok(Buffer.byteLength(packet.sql)<1024*1024);assert.ok(Buffer.byteLength(packet.verifySql)<1024*1024);
  assert.doesNotMatch(packet.sql,/\b(?:INSERT INTO|UPDATE|DELETE FROM|ALTER TABLE|DROP TABLE)\s+(?:auth\.|billing_candidate\.|private\.)/i);
  assert.doesNotMatch(packet.sql,/\b(?:CREATE FUNCTION|GRANT |REVOKE |TRUNCATE |net\.http|http_post|cron\.schedule)/i);
  assert.match(packet.sql,/BEGIN;/);assert.match(packet.sql,/COMMIT;\n$/);assert.match(packet.verifySql,/BEGIN READ ONLY;/);
});
for(const [name,change] of [
  ['production',x=>x.projectRef='tmdozaxdvammarxsxjai'],['retired staging',x=>x.projectRef='ovtkhdsvbkvqjbkujrqw'],
  ['duplicated actors',x=>x.actorIds.B=x.actorIds.A],['SQL injection',x=>x.actorIds.A="'; DROP TABLE auth.users; --"],
  ['unknown options',x=>x.serviceRole='not_allowed'],['invalid nonce',x=>x.nonce='invalid'],
])test(name+' refuses fixture preparation',()=>{const x=structuredClone(INPUT);change(x);assert.throws(()=>buildHostedPacket(x,COMMIT));});
test('output is private, outside the repository, non-overwriting and never applies itself',()=>{
  const dir=mkdtempSync(join(tmpdir(),'a17-hosted-'));
  try{assert.deepEqual(writePacket(INPUT,dir,COMMIT),{status:'PREPARED_NOT_APPLIED',files:4,fullA17Pass:false});
    for(const file of ['seed.sql','verify.sql','manifest.json','expected.json'])assert.equal(statSync(join(dir,file)).mode&0o777,0o600);
    assert.deepEqual(JSON.parse(readFileSync(join(dir,'expected.json'))),packet.expected);
    assert.throws(()=>writePacket(INPUT,dir,COMMIT));assert.throws(()=>writePacket(INPUT,process.cwd(),COMMIT));
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('real SQL seed, rollback guards, independent verification and actual collector',async t=>{
  const db=await openHostedFixture();
  try{
    for(const [name,setup,prefix=target] of [
      ['no target','', ''],['production target','',target.replace(PROJECT,'tmdozaxdvammarxsxjai')],
      ['missing provider user',`DELETE FROM auth.users WHERE id='${INPUT.actorIds.C}'`],
      ['unconfirmed provider user',`UPDATE auth.users SET email_confirmed_at=NULL WHERE id='${INPUT.actorIds.A}'`],
      ['banned provider user',`UPDATE auth.users SET banned_until=now()+interval '1 hour' WHERE id='${INPUT.actorIds.A}'`],
      ['prior sign in',`UPDATE auth.users SET last_sign_in_at=now() WHERE id='${INPUT.actorIds.A}'`],
      ['billing switch',"UPDATE billing_candidate.purchase_binding_config SET enabled=true"],
      ['grant drift','GRANT SELECT ON public.memories TO anon'],
      ['helper ACL drift','GRANT EXECUTE ON FUNCTION private.staging_export_actor() TO service_role'],
      ['helper volatility drift','ALTER FUNCTION private.staging_export_actor() IMMUTABLE'],
      ['prior application data',`INSERT INTO public.profiles(id) VALUES('${INPUT.actorIds.A}')`],
      ['active session',`INSERT INTO auth.sessions(id,user_id) VALUES('30000000-0000-4000-8000-000000000001','${INPUT.actorIds.A}')`],
      ['custom trigger',`CREATE FUNCTION public.offline_noop_trigger() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
        CREATE TRIGGER offline_fixture_hook BEFORE INSERT ON public.memories FOR EACH ROW EXECUTE FUNCTION public.offline_noop_trigger()`],
    ])await t.test(name+' rolls back without seeded records',async()=>{
      await assert.rejects(db.transaction(async tx=>{if(setup)await tx.exec(setup);await tx.exec(prefix+packet.body);}));
      assert.equal((await db.query('SELECT count(*)::int n FROM public.profiles')).rows[0].n,0);
    });
    await t.test('late failure rolls back all 1,072 application fixture rows',async()=>{
      await assert.rejects(db.transaction(async tx=>{await tx.exec(target+packet.body);throw Error('late_test_failure');}),/late_test_failure/);
      assert.equal((await db.query('SELECT count(*)::int n FROM public.memories')).rows[0].n,0);
    });
    await db.transaction(tx=>tx.exec(target+packet.body));
    await t.test('seed changes application rows only and read-only verification detects drift',async()=>{
      assert.equal((await db.query('SELECT count(*)::int n FROM auth.users')).rows[0].n,3);
      assert.equal((await db.query('SELECT count(*)::int n FROM auth.sessions')).rows[0].n,0);
      await db.exec(target.replaceAll('SET LOCAL','SET')+packet.verifySql);
      await assert.rejects(db.transaction(async tx=>{await tx.exec("UPDATE public.memories SET content='wrong' WHERE id=(SELECT id FROM public.memories LIMIT 1)");await tx.exec(target+packet.verifySql.replace('BEGIN READ ONLY;','').replace(/COMMIT;\n$/,''));}),/a17_seeded_values_mismatch/);
      await assert.rejects(db.transaction(tx=>tx.exec(target+packet.body)),/a17_fixture_existing_data/);
    });
    for(const pageCap of [250,37])await t.test('mocked provider + real SQL + actual collector matches A/B/C at page cap '+pageCap,async()=>{
      const provider=sqlProvider(db,{pageCap}),report=await run({fetchImpl:provider.fetchImpl});
      const failures=report.cases.filter(c=>!c.pass);assert.deepEqual(failures,[]);
      assert.deepEqual(validateReceipt(report),{status:'client_checks_passed',checks:122,passed:122,fullA17Pass:false});
      assert.equal(report.counts.refreshRequests,0);assert.equal(report.counts.privilegedRequests,0);
      const encoded=JSON.stringify(report);
      for(const secret of ['OFFLINE_SIGNATURE','OFFLINE_REFRESH','OFFLINE_ONLY_A17_PASSWORD','A17_HOSTED_PRIVATE_CANARY',...Object.values(EMAILS),...Object.values(INPUT.actorIds)])assert.ok(!encoded.includes(secret));
      assert.ok(provider.calls.every(c=>c.path.startsWith('/auth/v1/')||c.path.startsWith('/rest/v1/')));
      assert.equal((await db.query('SELECT count(*)::int n FROM auth.sessions')).rows[0].n,0);
    });
    await t.test('an export failure cannot suppress other actors or independent security reads',async()=>{
      let injected=false;const provider=sqlProvider(db,{mutate:(c,r)=>{
        if(!injected&&c.label==='A'&&c.path==='/rest/v1/prayers'&&c.query.has('user_id')){injected=true;return new Response('{',{status:200,headers:{'content-type':'application/json'}});}return r;
      }});const report=await run({fetchImpl:provider.fetchImpl});
      assert.equal(report.status,'blocked');assert.equal(report.cases.find(c=>c.name==='A_export_exact').pass,false);
      for(const name of ['A_B_memories_denied','B_export_exact','C_export_exact','C_shared_family_prayers','A_local_signout'])assert.equal(report.cases.find(c=>c.name===name).pass,true,name);
      assert.equal(validateReceipt(report).fullA17Pass,false);
    });
    await t.test('Auth rejection prevents that actor export while other actors and sign-out still execute',async()=>{
      const provider=sqlProvider(db,{mutate:(c,r)=>c.label==='A'&&c.path==='/auth/v1/user'?
        new Response(JSON.stringify({message:'OFFLINE_PRIVATE_BODY'}),{status:401,headers:{'content-type':'application/json'}}):r});
      const report=await run({fetchImpl:provider.fetchImpl});
      assert.equal(report.cases.find(c=>c.name==='A_issued_bearer').pass,false);
      assert.equal(report.cases.find(c=>c.name==='A_export_exact').reason,'not_run');
      assert.equal(report.cases.find(c=>c.name==='B_export_exact').pass,true);
      assert.equal(report.cases.find(c=>c.name==='A_local_signout').pass,true);
      assert.ok(!JSON.stringify(report).includes('OFFLINE_PRIVATE_BODY'));assert.equal(validateReceipt(report).status,'blocked');
    });
    await t.test('a leaked unrelated record keeps qualification blocked even when own export matches',async()=>{
      const b=buildFixture(INPUT).raw.prayers.find(r=>r.user_id===INPUT.actorIds.B);
      const provider=sqlProvider(db,{mutate:(c,r)=>c.label==='A'&&c.path==='/rest/v1/prayers'&&c.query.get('id')==='eq.'+b.id?
        new Response(JSON.stringify([b]),{headers:{'content-type':'application/json','content-range':'0-0/1'}}):r});
      const report=await run({fetchImpl:provider.fetchImpl});
      assert.equal(report.cases.find(c=>c.name==='A_export_exact').pass,true);
      assert.equal(report.cases.find(c=>c.name==='A_B_prayers_denied').pass,false);
      assert.equal(report.cases.find(c=>c.name==='C_export_exact').pass,true);
      assert.equal(validateReceipt(report).status,'blocked');
    });
  }finally{await db.close();}
});
for(const [name,method,path,body] of [
  ['production','GET','https://tmdozaxdvammarxsxjai.supabase.co/auth/v1/user'],
  ['refresh','POST','/auth/v1/token?grant_type=refresh_token',{}],['admin','GET','/auth/v1/admin/users'],
  ['RPC','POST','/rest/v1/rpc/get_app_admin_role',{}],['checkout','POST','/functions/v1/subscription-api',{action:'checkout'}],
  ['write','POST','/rest/v1/memories',{}],['unlisted table','GET','/rest/v1/auth.users?select=*'],
  ['redirect origin','GET','//evil.invalid/auth/v1/user'],
])test(name+' route is blocked before network',()=>assert.throws(()=>allowRoute(path,method,body)));
test('bearer checks reject wrong role, issuer, audience, subject, session and clock boundaries',()=>{
  const now=Date.now();assert.ok(inspectBearer(fakeToken('A',now),INPUT.actorIds.A,now));
  for(const patch of [{role:'service_role'},{iss:'https://example.invalid/auth/v1'},{aud:'other'},{sub:INPUT.actorIds.B},{session_id:'invalid'},
    {exp:Math.floor(now/1000)+30},{exp:Math.floor(now/1000)-1},{exp:Math.floor(now/1000)+10000}])assert.throws(()=>inspectBearer(fakeToken('A',now,patch),INPUT.actorIds.A,now));
});
for(const [name,fetchImpl] of [
  ['network',async()=>{throw Error('OFFLINE_PRIVATE_BODY');}],['malformed',async()=>new Response('{',{headers:{'content-type':'application/json'}})],
  ['redirect',async()=>new Response('{}',{status:302,headers:{'content-type':'application/json'}})],
  ['oversized',async()=>new Response('x'.repeat(2*1024*1024+1),{headers:{'content-type':'application/json'}})],
  ['wrong MIME',async()=>new Response('{}',{headers:{'content-type':'text/html'}})],
])test(name+' response fails with a fixed diagnostic',async()=>{
  await assert.rejects(transport({fetchImpl}).request('/auth/v1/user','GET',undefined,{token:fakeToken('A'),id:INPUT.actorIds.A}),e=>!e.message.includes('OFFLINE_PRIVATE_BODY'));
});
test('stale preflight, unsafe schemas, wrong emails and duplicate credentials are refused',()=>{
  for(const change of [x=>x.preflight.checkedAt='2020-01-01T00:00:00Z',x=>x.preflight.checkedAt='2099-01-01T00:00:00Z',
    x=>x.preflight.apiSchemas.push('private'),x=>x.preflight.controlsDisabled=false,x=>x.accounts.A.email=EMAILS.B,
    x=>x.accounts.C.password=x.accounts.A.password]){const c=config();change(c);assert.throws(()=>validateConfig(JSON.stringify(c,null,2)+'\n',packet.manifest,Date.now()));}
});
test('absent live approval, dirty source and edited manifest cannot send any request',async()=>{
  for(const options of [{env:{}},{workingTreeClean:()=>false},{manifest:{...packet.manifest,expectedSha256:'0'.repeat(64)}},{env:{...env(),GITHUB_ACTIONS:'true'}}]){
    let calls=0;const report=await run({...options,fetchImpl:async()=>{calls++;throw Error('forbidden');}});
    assert.equal(calls,0);assert.equal(report.status,'blocked');assert.equal(validateReceipt(report).passed,0);
  }
});
test('extra exported credentials, missing defaults, incomplete pages and forged receipts cannot pass',async()=>{
  const wanted=buildFixture(INPUT).expected.A;
  const value={exported_at:new Date().toISOString(),...structuredClone(wanted),export_manifest:{schema_version:1,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:Object.fromEntries(Object.entries(wanted).map(([t,r])=>[t,r.length]))}};
  matchExport(value,wanted,Date.now());
  for(const change of [x=>x.memories.pop(),x=>delete x.profile[0].created_at,x=>x.access_token='OFFLINE_PRIVATE_BODY',x=>x.profile[0].created_at='wrong']){const v=structuredClone(value);change(v);assert.throws(()=>matchExport(v,wanted,Date.now()));}
  const receipt=await run({env:{}});
  for(const change of [x=>x.fullA17Pass=true,x=>x.cases[0].reason='OFFLINE_PRIVATE_BODY',x=>x.secret='OFFLINE_PRIVATE_BODY',x=>x.clientChecksPassed=true]){const v=structuredClone(receipt);change(v);assert.throws(()=>validateReceipt(v));}
  assert.equal(TABLES.length,20);assert.ok(ORIGIN.endsWith(PROJECT+'.supabase.co'));
});
test('ambiguous JSON, escaped duplicate keys, invalid numbers and nesting cannot hide evidence',()=>{
  const value={a:[true,false,null,{b:'x"y'}],n:-125};
  assert.deepEqual(strictJson(JSON.stringify(value)),value);assert.equal(strictJson('-1.25e2'),-125);
  for(const raw of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"a":{"b":1,"b":1}}','{"n":1e999}','[1,]',
    '{"a":01}','{}junk','\ufeff{}','['.repeat(66)+']'.repeat(66)])assert.throws(()=>strictJson(raw));
});
test('incorrect Content-Range is rejected even with successful HTTP and valid JSON',async()=>{
  for(const range of [null,'0-0/*','0-4/1','1-1/1','*/1']){
    const ch=transport({fetchImpl:async()=>new Response(JSON.stringify([{id:INPUT.actorIds.A}]),{headers:{'content-type':'application/json',...(range?{'content-range':range}:{})}})});
    await assert.rejects(ch.rows('profiles','id',INPUT.actorIds.A,0,{id:INPUT.actorIds.A,token:fakeToken('A')}));
  }
});
test('blocked CLI and receipt checker print only allowlisted summaries and preserve existing outputs',()=>{
  const dir=mkdtempSync(join(tmpdir(),'a17-runner-cli-'));const canary='OFFLINE_CLI_CREDENTIAL_MUST_NOT_LEAK';
  try{
    const manifest=join(dir,'manifest.json'),receipt=join(dir,'receipt.json');
    writeFileSync(manifest,JSON.stringify(packet.manifest,null,2)+'\n');
    const cleanEnv={...process.env,SOLAPATH_STAGING_EXPORT_CONFIG_JSON:canary};delete cleanEnv.SOLAPATH_A17_ALLOW_LIVE;
    const invoke=(script,...args)=>spawnSync(process.execPath,['--no-warnings',script,...args],{encoding:'utf8',env:cleanEnv});
    const run=invoke('scripts/run-staging-export-hosted.mjs',manifest,receipt);
    assert.equal(run.status,1);assert.equal(JSON.parse(run.stdout).status,'blocked');assert.equal(statSync(receipt).mode&0o777,0o600);
    assert.ok(!(run.stdout+run.stderr+readFileSync(receipt,'utf8')).includes(canary));
    const check=invoke('scripts/check-staging-export-hosted-receipt.mjs',receipt);assert.equal(check.status,1);assert.equal(JSON.parse(check.stdout).passed,0);
    const before=readFileSync(receipt,'utf8'),again=invoke('scripts/run-staging-export-hosted.mjs',manifest,receipt);
    assert.equal(again.status,1);assert.equal(readFileSync(receipt,'utf8'),before);
    writeFileSync(receipt,before.replace('{\n','{\n  "schemaVersion": 1,\n'));
    const bad=invoke('scripts/check-staging-export-hosted-receipt.mjs',receipt);assert.equal(bad.status,1);assert.equal(bad.stderr.trim(),'a17_hosted_receipt_blocked');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
