import {exerciseHistory} from './history-local-auth.mjs';
import {exerciseRetrieval} from './memory-local-auth.mjs';
import {localPurpose,memoryControls} from './memory-controls-fixture.mjs';
// Disposable CLI stack only. No hosted client, upload, file delivery or external e-mail.
import {extendedFixture} from './export-extended-fixture.mjs';
import {collectorFor} from '../email-history/collector.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {createClient} from '@supabase/supabase-js';
import {buildBootstrap} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {buildExportSchema} from '../../../scripts/assemble-staging-export-schema.mjs';
import {buildHostedPacket} from '../../../scripts/prepare-staging-export-hosted.mjs';
import {matchExport} from '../../../scripts/run-staging-export-hosted.mjs';
import {PROJECT,EMAILS,FIXTURE,LABELS,TABLES,read,hash,buildFixture} from '../staging-export/hosted/model.mjs';
import {exportTrial,reviewedFamilyTrigger} from './current-family-fixtures.mjs';

const origin='http://127.0.0.1:54321';
const {API_URL,ANON_KEY,SERVICE_ROLE_KEY,GITHUB_RUN_ID,RUNNER_ENVIRONMENT}=process.env;
assert.equal(API_URL,origin);
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');
assert.match(GITHUB_RUN_ID,/^\d+$/);
assert.ok(ANON_KEY&&SERVICE_ROLE_KEY);
const sql=input=>execFileSync('docker',['exec','-i','supabase_db_exportlocal'+GITHUB_RUN_ID,
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
 {input,encoding:'utf8',timeout:45000}).trim();
assert.equal(sql('select count(*) from auth.users'),'0');
const ledger=readFileSync(process.argv[2],'utf8');
const bootstrap=buildBootstrap().sql;
assert.equal(hash(ledger),'5dc3cbdd12d59c895a13a100a8a39be26f290e1319412f192241aa1998d111ce');
assert.equal(hash(bootstrap),'7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a');
// The old SQL requires two transaction-local fixture settings. The only
// connection used here is psql inside this job's throwaway container.
const settings=purpose=>`set local solapath.staging_project='${PROJECT}';set local solapath.staging_purpose='${purpose}';`;
sql(['begin;',bootstrap,ledger,settings('a17-export-v1'),buildExportSchema().body,
 settings('a17-export-indexes-v1'),read('tests/subscriptions/staging-export/supporting-indexes.sql'),
 "notify pgrst,'reload schema';commit;"].join('\n'));
assert.equal(sql('select '+reviewedFamilyTrigger),'t');
console.log('PASS export schema and indexes with exact current Family trigger');
const client=(key=ANON_KEY,customFetch=fetch)=>createClient(origin,key,{
 auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
 global:{fetch:(url,init)=>{assert.equal(new URL(url).origin,origin);return customFetch(url,{...init,redirect:'error'})}}
});
const admin=client(SERVICE_ROLE_KEY);
const ok=({error,data},action)=>{if(error)throw Error(action+' failed, status '+error.status+', code '+error.code);return data};
const credentials={},actorIds={},sessions={};
for(const label of LABELS){
 credentials[label]={email:EMAILS[label],password:randomBytes(30).toString('hex')};
 const {user}=ok(await admin.auth.admin.createUser({...credentials[label],email_confirm:true}),'create');
 actorIds[label]=user.id;
}
const input={projectRef:PROJECT,actorIds,nonce:randomBytes(16).toString('hex')};
const {body,verify}=exportTrial(buildHostedPacket(input,execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()));
sql('begin;'+settings(FIXTURE)+'\n'+body+'\ncommit;');
sql(settings(FIXTURE).replaceAll('set local','set')+'\n'+verify);
console.log('PASS synthetic three-account seed and independent column comparison');
for(const [purpose,definition] of extendedFixture()){
 sql('begin;'+settings(purpose)+'\n'+definition+'\ncommit;');
 console.log('PASS installed',purpose);
}
sql(`insert into billing_candidate.daily_usage(account_id,day_utc,feature,used)
 select id,(now() at time zone 'UTC')::date,'ask',row_number() over(order by email)::integer from auth.users;
 notify pgrst,'reload schema';`);
const fixture=buildFixture(input);
const family=fixture.perActor.A.family_profiles[0].id;
// Rehearse the candidate addition against a populated fixture using
// its earlier single-column cascade. All changes, including the simulated
// inconsistent row, stay inside a single rolled-back transaction.
const readOwnership=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const changeOwnership=readOwnership('ask-ownership-change.sql');
assert.equal(sql(readOwnership('ask-ownership-preflight.sql')),'t|t|t');
const rehearsal=sql(`begin;
 alter table public.ask_messages drop constraint a17_ask_messages_parent_owner;
 alter table public.ask_conversations drop constraint a17_ask_conversations_id_owner;
 savepoint consistent;
 update public.ask_messages set user_id='${actorIds.B}' where user_id='${actorIds.A}';
 do $check$
 begin
  begin
   execute $statement$${changeOwnership}$statement$;
   raise exception 'expected refusal';
  exception when raise_exception then
   if sqlerrm<>'chat owner reconciliation required' then raise; end if;
  end;
 end;
 $check$;
 rollback to consistent;
 ${changeOwnership}
 do $check$
 begin
  begin
   update public.ask_messages set user_id='${actorIds.B}' where user_id='${actorIds.A}';
   raise exception 'expected owner check';
  exception when foreign_key_violation then null;
  end;
  begin
   execute $statement$${changeOwnership}$statement$;
   raise exception 'expected duplicate refusal';
  exception when raise_exception then
   if sqlerrm<>'review existing chat owner keys' then raise; end if;
  end;
 end;
 $check$;
 delete from public.ask_conversations where user_id='${actorIds.A}';
 select (select count(*) from public.ask_messages where user_id='${actorIds.A}'),
   (select count(*) from public.ask_messages where user_id in ('${actorIds.B}','${actorIds.C}'));
 rollback;`);
assert.equal(rehearsal,'0|2');
assert.equal(sql(readOwnership('ask-ownership-preflight.sql')),'t|t|t');
console.log('PASS owner key rehearsal rejected inconsistent chat history, duplicate install and wrong owner, preserved two peers and rolled back');
const built=await build({stdin:{contents:"export * from './src/lib/dataExport.ts'; export * from './src/lib/ownedMemories.ts'; export * from './src/lib/ownedAskHistory.ts'; export * from './src/lib/deleteOwnedMemories.ts'; export * from './src/lib/memoryPreference.ts';",resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,
 format:'iife',globalName:'app',platform:'neutral',plugins:[{name:'local-auth',setup(b){
  b.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'client',namespace:'local'}));
  b.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'export const supabase=activeClient'}));
 }}]});
const exporter=new Function('activeClient',built.outputFiles[0].text+'\nreturn app;');
const loss={drop:false,calls:0};
let leave=false,pages=0;
const duringDownload=new Map();
await delay(2000);
for(const label of LABELS){
 const c=client(ANON_KEY,async(url,init)=>{
  const reply=await fetch(url,init);
  const path=new URL(url).pathname;
  if(label==='A'&&path==='/rest/v1/memories')pages++;
  if(label==='A'&&path==='/rest/v1/rpc/start_ask_chat_v1'&&reply.ok){
   loss.calls++;
   if(loss.drop){
    loss.drop=false;
    await reply.arrayBuffer();
    throw new TypeError('Simulated lost acknowledgement');
   }
  }
  // Remove C from a second, independently signed-in client after shared
  // data was read but before the exporter's final membership check.
  if(reply.ok&&path==='/rest/v1/family_prayers'&&duringDownload.has(label)){
   const act=duringDownload.get(label);
   duringDownload.delete(label);
   await act();
  }
  if(label==='C'&&leave&&path==='/rest/v1/family_prayers'){
   leave=false;
   ok(await sessions.A.rpc('remove_family_adult',{p_family_profile_id:family,p_target_profile_id:actorIds.C}),'remove adult');
  }
  return reply;
 });
 const {user}=ok(await c.auth.signInWithPassword(credentials[label]),'login');
 assert.equal(user.id,actorIds[label]);
 sessions[label]=c;
 const app=exporter(c);
 const value=await app.exportUserData(user.id,AbortSignal.timeout(30000));
 matchExport(value,fixture.expected[label],Date.now());
 if(label==='A')assert.equal(pages,5);
 await assert.rejects(app.exportUserData(actorIds[label==='A'?'B':'A']),/data_export_unavailable/);
 console.log('PASS account '+label+' exact listed export and rejected other account');
}
let denied=0;
for(const label of LABELS)for(const peer of LABELS.filter(x=>x!==label)){
 for(const table of TABLES){
  if(table.startsWith('family_')&&(peer==='C'||(label==='C'&&peer==='A')))continue;
  const data=ok(await sessions[label].from(table).select('id').eq('id',fixture.perActor[peer][table][0].id),'isolation');
  assert.equal(data.length,0);
  denied++;
 }
}
console.log('PASS scoped cross-account reads returning no rows:',denied);
const c=exporter(sessions.C);
const shared=()=>c.exportUserDataWithSharedHouseholds(actorIds.C,AbortSignal.timeout(30000));
const before=await shared();
const household=['family_profiles','family_members','family_walks','family_prayers'];
for(const table of household)assert.deepEqual(before[table],fixture.expected.A[table]);
for(const id of Object.values(actorIds))assert.ok(!JSON.stringify(before).includes(id));
console.log('PASS shared adult receives only allowed household fields');
const extended=label=>collectorFor(sessions[label])(actorIds[label],AbortSignal.timeout(30000));
for(const [index,label] of LABELS.entries()){
 const data=await extended(label);
 assert.equal(data.export_manifest.schema_version,9);
 assert.equal(Object.keys(data.export_manifest.table_counts).length,72);
 for(const [name,count] of Object.entries(data.export_manifest.table_counts))assert.equal(data[name].length,count,name);
 assert.deepEqual(data.billing_daily_usage.map(r=>r.used),[index+1]);
 assert.equal(data.communication_preferences.length,[3,1,0][index]);
 assert.equal(data.communication_email_enrollments.length,label==='C'?0:1);
 assert.equal(data.communication_email_unsubscribe_tests.length,label==='C'?0:1);
 assert.ok(!/address_hash|token_hash|invite_code|lease_token|signed_payload/.test(JSON.stringify(data)));
 await assert.rejects(collectorFor(sessions[label])(actorIds[label==='A'?'B':'A']),/data_export_unavailable/);
 console.log('PASS 72 categories, daily counts, preference and email isolation for account '+label);
}
sql(`insert into billing_candidate.family_seats(family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,accepted_at)
 select a.family_profile_id,a.profile_id,b.profile_id,a.id,b.id,'accepted',clock_timestamp()
 from public.family_account_memberships a join public.family_account_memberships b using(family_profile_id)
 where a.role='OWNER' and b.role='ADULT';`);
assert.equal(sql("select count(*) from billing_candidate.family_seats where state='accepted'"),'1');
const householdBefore=await extended('C');
assert.equal(householdBefore.billing_family_seats[0].state,'accepted');
if(process.env.SOLAPATH_COMBINED_TEST==='1'){
 const {exerciseClosure}=await import('./export-closure-local.mjs');
 await exerciseClosure({client,credentials,duringDownload,sql,origin,actorIds,sessions,extended,exporter,householdBefore,admin,ok,family});
}else{
leave=true;
await assert.rejects(extended('C'),/data_export_unavailable/);
assert.equal(leave,false);
assert.equal(sql("select count(*) from billing_candidate.family_seats where state='revoked'"),'1');
const former=await extended('C');
assert.equal(former.billing_family_seats[0].state,'revoked');
assert.deepEqual(former.billing_daily_usage,householdBefore.billing_daily_usage);
assert.deepEqual(former.community_family_memberships,[]);
for(const table of household)assert.deepEqual(former[table],[]);
console.log('PASS removal during v9 export suppresses the file and retry excludes household data');
const after=await shared();
for(const table of household)assert.deepEqual(after[table],[]);
assert.deepEqual(after.profile,before.profile);
assert.deepEqual((await exporter(sessions.A).exportUserDataWithSharedHouseholds(actorIds.A)).family_walks,before.family_walks);
assert.equal(sql('select public.billing_release_enabled()'),'f');
assert.equal(sql('select '+reviewedFamilyTrigger),'t');
// The Staging export fixture is deliberately read-only. Prove the client refuses
// to report success before exercising a synthetic owner policy in this container.
const erase=(actor,owner)=>exporter(sessions[actor]).deleteOwnedMemories(actorIds[owner],AbortSignal.timeout(15000));
const memoryCount=label=>Number(sql("select count(*) from public.memories where user_id='"+actorIds[label]+"'"));
const original=LABELS.map(memoryCount);
assert.deepEqual(original,[1005,1,1]);
const browse=exporter(sessions.A);
const seen=new Set();
for(let page=0;page<21;page++){
 const {rows,total}=await browse.readOwnedMemoryPage(actorIds.A,page,1005);
 assert.equal(total,1005);assert.equal(rows.length,page===20?5:50);
 for(const row of rows)seen.add(row.id);
}
assert.deepEqual(seen,new Set(fixture.perActor.A.memories.map(row=>row.id)));
await assert.rejects(browse.readOwnedMemoryPage(actorIds.B,0),/account_changed/);
assert.equal((await exporter(sessions.B).readOwnedMemoryPage(actorIds.B,0)).total,1);
console.log('PASS signed-in Memory pages reach all 1005 IDs exactly once and isolate the second account');
await assert.rejects(erase('B','A'),/account_changed/);
await assert.rejects(erase('A','A'),/delete_failed/);
assert.deepEqual(LABELS.map(memoryCount),original);
sql("grant delete on public.memories to authenticated;");
await assert.rejects(erase('A','A'),/delete_unconfirmed/);
assert.deepEqual(LABELS.map(memoryCount),original);
const permissions=action=>sql('begin;'+localPurpose+memoryControls(action)+'commit;');
sql('revoke delete on public.memories from authenticated');
permissions('install');
assert.deepEqual(LABELS.map(memoryCount),original);
const change=exporter(sessions.A).changeOwnedMemory;
const one=fixture.perActor.A.memories[0], otherRecord=fixture.perActor.B.memories[0];
await assert.rejects(change(actorIds.A,otherRecord.id,'delete'),/memory_unconfirmed/);
await assert.rejects(change(actorIds.A,otherRecord.id,false),/memory_unconfirmed/);
await change(actorIds.A,one.id,!one.active);
assert.equal(sql("select active from public.memories where id='"+one.id+"'"),one.active?'f':'t');
await change(actorIds.A,one.id,'delete');
assert.deepEqual(LABELS.map(memoryCount),[1004,1,1]);
await assert.rejects(browse.readOwnedMemoryPage(actorIds.A,20,1005),/memory_page_unavailable/);
assert.equal((await browse.readOwnedMemoryPage(actorIds.A,20)).rows.length,4);
await assert.rejects(change(actorIds.A,one.id,'delete'),/memory_unconfirmed/);

console.log('PASS single-record toggle and delete confirmed, filtered and stale changes refused');
await erase('A','A');
assert.deepEqual(LABELS.map(memoryCount),[0,1,1]);
await erase('A','A');
assert.deepEqual(LABELS.map(memoryCount),[0,1,1]);
const cleaned=await extended('A');
assert.equal(cleaned.memories.length,0);
assert.equal(cleaned.prayers.length,fixture.expected.A.prayers.length);
assert.equal((await extended('B')).memories.length,1);
permissions('remove');
await assert.rejects(erase('B','B'),/delete_failed/);
assert.deepEqual(LABELS.map(memoryCount),[0,1,1]);
console.log('PASS rollback restores read-only access without deleting either remaining record');
console.log('PASS real Auth rejects wrong owner, read-only and silent zero-row deletion, verifies removal and preserves two accounts and prayers');
if(process.env.SOLAPATH_CONTINUITY_TEST==='1'){
 const {exercise}=await import('./continuity-exercise.ts');
 const {profileSessionFixture}=await import('./profile-session-fixture.mjs');
 // Reproduce the current Staging profile grants in this throwaway stack.
 sql(`grant select,insert,update on public.profiles to service_role;
  grant insert,select,delete on public.family_profiles,public.family_account_memberships to service_role;
  grant select,update on public.profiles to authenticated;
  grant execute on function public.billing_release_enabled() to service_role;
  ${profileSessionFixture}
  notify pgrst,'reload schema';`);
 await delay(1500);
 const baseline=()=>sql('select (select count(*) from auth.users),(select count(*) from public.profiles),(select count(*) from auth.sessions)');
 const prior=baseline();
 const outcome=await exercise(admin,()=>client(),exporter);
 console.log('Continuity',JSON.stringify(outcome));
 assert.equal(outcome.ok,true);
 assert.equal(baseline(),prior);
 console.log('PASS two new profiles, exports, sign-out, removal and survivor recheck returned to exact baseline counts');
}
await exerciseRetrieval({sql,origin,actorIds,sessions,fixture});
await exerciseHistory({sql,actorIds,sessions,exporter,fixture,loss,extended});
for(const session of Object.values(sessions))ok(await session.auth.signOut({scope:'local'}),'sign out');
assert.equal(sql('select count(*) from auth.sessions'),'0');
console.log('PASS removal during export discards the file, retires the seat, preserves personal and owner rows and ends sessions');
}
