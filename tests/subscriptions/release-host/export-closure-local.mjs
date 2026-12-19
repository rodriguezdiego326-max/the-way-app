import {collectorFor} from '../email-history/collector.mjs';
// Import only inside the temporary export job. Never emit an installation
// packet or accept a hosted database connection.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildDeletionExtension} from '../../../scripts/assemble-deletion-extension.mjs';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {rateDDL} from './staging-ask-rate.mjs';
import {prepareLogs} from './ask-log-fixture.mjs';
import {query as linkQuery} from './deletion-links.mjs';
import {query as legacyCatalog,sessionCatalog} from './deletion-catalog.mjs';
import {reviewedFamilyTrigger} from './current-family-fixtures.mjs';

const missing=['account_deletion_audit','accountability_relationships','ai_usage_log','church_admin_claims',
 'church_memberships','circle_check_ins','circle_invitations','circle_members','encouragements',
 'group_discussions','prayer_acknowledgements','shared_prayers','shared_reflections',
 'shared_scripture_studies','theological_concern_reports'];
const related=['church_groups','church_live_translation_settings'];
function assemble(){
 const module=buildDeletionExtension({withTranslation:true});
 assert.equal(module.sha256,'cc07501a4f241100ad4b5a1afe8634faf4177f496ff63b2c63a29b87f02db12e');
 // Usage logging is shared with Ask. Use one definition and its restricted
 // column grants. Keep the current rate bucket instead of the historical one.
 const required=[...missing,...related].filter(t=>t!=='ai_usage_log');
 const lines=[],created=[],func=[];
 for(const {text} of sqlStatements(module.sql)){
  if(/^CREATE OR REPLACE FUNCTION public\.delete_account_data\(/i.test(text)){
   func.push(text.replace(/^CREATE OR REPLACE FUNCTION/i,'CREATE FUNCTION'));
   continue;
  }
  const match=/^(?:CREATE TABLE (?:IF NOT EXISTS )?|ALTER TABLE |CREATE UNIQUE INDEX IF NOT EXISTS \w+ ON )(?:public\.)?(\w+)/i.exec(text.replace(/\s+/g,' '));
  if(!match||!required.includes(match[1]))continue;
  if(/^CREATE TABLE/i.test(text))created.push(match[1]);
  lines.push(text.replace(/^CREATE TABLE IF NOT EXISTS /i,'CREATE TABLE ').replace(/^CREATE UNIQUE INDEX IF NOT EXISTS /i,'CREATE UNIQUE INDEX '));
 }
 assert.deepEqual(created.sort(),required.sort());
 assert.equal(func.length,1);
 lines.push('revoke all on table '+required.map(t=>'public.'+t).join(',')+' from public,anon,authenticated,service_role;',
 'revoke all on sequence public.account_deletion_audit_id_seq from public,anon,authenticated,service_role;');
 prepareLogs(s=>lines.push(s));
 lines.push(func[0],
 'revoke all on function public.delete_account_data(uuid,text) from public,anon,authenticated,service_role;',
 'grant execute on function public.delete_account_data(uuid,text) to service_role;');
 return lines.join('\n');
}

export async function exerciseClosure({client,credentials,duringDownload,sql,origin,actorIds,sessions,extended,exporter,householdBefore,admin,ok,family}){
 assert.equal(origin,'http://127.0.0.1:54321');
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.SOLAPATH_COMBINED_TEST,'1');
 const {A,B,C}=actorIds;
 for(const id of [A,B,C,family])assert.match(id,/^[a-f0-9-]{36}$/);
 assert.equal(sql(`select (select count(*) from auth.users),(select count(*) from auth.users where email like '%@example.invalid'),
  (select count(*) from public.profiles),public.billing_release_enabled(),${reviewedFamilyTrigger}`),'3|3|3|f|t');
 const customer=process.env.SOLAPATH_CUSTOMER_CLOSURE==='1';
 const inventory=()=>sql(customer?sessionCatalog:legacyCatalog).split('\n').map(row=>row.split('|').slice(1));
 let verifyCounters;
 if(customer){
  const {prepareCounters}=await import('./ask-rate-legacy.mjs');
  verifyCounters=prepareCounters(sql);
 }else sql('begin;'+rateDDL+'commit;');
 const fields=statement=>sql(statement).split('\n').map(line=>line.split('|').slice(0,3).join('|'));
 const before=['field|matched|52','field|table_absent|20','link|matched|16'];
 assert.deepEqual(fields(linkQuery),before);
 const initial=inventory();
 assert.deepEqual(initial,[['t','59','44','{'+missing.join(',')+'}','','absent'],['f','3','1','{'+related.join(',')+'}','','absent']]);
 console.log('PASS populated export fixture reproduces 15 direct and 2 related missing tables and absent deletion routine');
 const sessionGuard=customer?readFileSync(new URL('./customer-closure/session.sql',import.meta.url),'utf8'):'';
 const ddl=assemble()+'\n'+sessionGuard;
 const prefix="begin;set local search_path=public,extensions,pg_temp;set local lock_timeout='3s';";
 // Test only the relation block on this local database. The outer
 // hosted project check must always reject a disposable cluster.
 if(customer){
  const storage=readFileSync(new URL('staging-closure-storage.sql',import.meta.url),'utf8');
  const split=storage.indexOf(' -- New relations only');
  const gate=storage.indexOf(' -- Staging V2 identity');
  assert.ok(split>gate && gate>0);
  const relations=storage.slice(split);
  assert.equal((relations.match(/create table public\./gi)||[]).length,16);
  assert.doesNotMatch(relations,/\b(?:grant|drop|truncate\s+|insert into|create function|create policy|delete from)\b/i);
  const trial=storage.slice(0,gate)+relations;
  const setup=[];
  prepareLogs(s=>setup.push(s));
  const provision=prefix+setup.join('\n')+'\n'+trial;
  const check=sql(provision+`
   select count(*) from pg_class c where relnamespace='public'::regnamespace and relrowsecurity
    and obj_description(c.oid,'pg_class')='SOLAPATH Staging V2 closure storage v1';
   select count(*) from public.account_deletion_audit;
   rollback;`);
  assert.equal(check,'16\n0');
  assert.deepEqual(inventory(),initial);
  assert.deepEqual(fields(linkQuery),before);
  const challenge=sql(prefix+`do $reject$ begin
    begin
     ${storage}
     raise exception 'unrecognized host allowed';
    exception when others then
     if sqlerrm<>'unexpected staging fingerprint' then raise; end if;
    end;
   end $reject$; select 'blocked'; rollback;`);
  assert.equal(challenge,'blocked');
  console.log('PASS all 16 restricted staging tables created and rolled back, wrong host refused');
 }
 sql(prefix+ddl+'\nrollback;');
 assert.deepEqual(inventory(),initial);
 assert.deepEqual(fields(linkQuery),before);
 assert.equal(sql("select to_regclass('public.audit_trail') is null"),'t');
 assert.deepEqual((await extended('C')).billing_family_seats,householdBefore.billing_family_seats);
 console.log('PASS rollback restores initial catalog and preserves accepted shared access');
 sql(prefix+ddl+"\nnotify pgrst,'reload schema';commit;");
 assert.deepEqual(inventory(),[['t','59','59','','','definition_match_only'],['f','3','3','','','definition_match_only']]);
 assert.deepEqual(fields(linkQuery),['field|matched|72','link|matched|16']);
 if(customer)(await import('./customer-closure/shared-links-local.mjs')).testSharedLinks(sql,A,C);
 if(customer)(await import('./customer-closure/circle-owner-local.mjs')).testInvitations(sql,A,B,C);
 // Alter expectations only. A missed column or changed delete behavior
 // must fail even when the tables and function still exist.
 const drift=linkQuery.replace("('ask_messages','user_id','uuid')","('ask_messages','unknown_field','uuid')")
  .replace("('memories','user_id','uuid')","('memories','user_id','text')")
  .replace("('public.ask_messages','conversation_id,user_id','public.ask_conversations','c')","('public.ask_messages','conversation_id,user_id','public.ask_conversations','r')")
  .replace("('public.family_profiles','profile_id','public.profiles','r')","('public.family_profiles','profile_id','public.profiles','c')");
 assert.deepEqual(fields(drift),['field|column_absent|1','field|matched|70','field|review_type|1','link|matched|14','link|review_link|2']);
 console.log('PASS all 72 required columns and 16 deletion links, detected missing field, changed type and both changed delete rules');
 const report=sql(readFileSync(new URL('ask-service-readiness.sql',import.meta.url),'utf8'));
 const components=report.split('\n').filter(s=>/^(usage|audit|request guard)\|/.test(s));
 assert.equal(components.length,3);
 assert.ok(components.every(s=>s.endsWith('|catalog_match')));
 sql(`begin;set local role service_role;
  insert into public.ai_usage_log(provider,model,success) values('isolated','synthetic',true);
  insert into public.audit_trail(query_id,provider) values('local-event','isolated');
  ${customer?`update public.rate_limit_buckets set tokens=case identifier when '${A}' then 1 else 2 end
    where identifier in ('${A}','${C}');`:`insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at)
    values('${A}','intelligence',1,now()),('${C}','intelligence',2,now());`}
  commit;`);
 for(const table of ['ai_usage_log','audit_trail']){
  for(const client of [sessions.A,sessions.C,admin])assert.ok((await client.from(table).select('provider')).error);
 }
 const counts=()=>sql(`select
  (select count(*) from public.memories where user_id='${A}'),
  (select count(*) from public.ask_conversations where user_id='${A}'),
  (select count(*) from public.ask_messages where user_id='${A}'),
  (select count(*) from public.rate_limit_buckets where profile_id='${A}'),
  (select count(*) from billing_candidate.daily_usage where account_id='${A}'),
  (select count(*) from public.account_deletion_audit)`);
 assert.equal(counts(),'1005|1|1|1|1|0');
 // A reviewed B in another household. C has no part in this review.
 // Seed a past decision only. Exercise withdrawal through B's real session.
 const reviewFields=['billing_adult_review_requests','billing_adult_review_audit','billing_adult_eligibility'];
 if(customer){
  const mid=sql(`select id from public.family_account_memberships where profile_id='${B}'`);
  assert.match(mid,/^[a-f0-9-]{36}$/);
  sql(`begin;
   insert into billing_candidate.adult_review_requests(membership_id,account_id,requested_at,state,reviewed_at,reviewer_id)
    values('${mid}','${B}',now()-interval '3 days','approved',now()-interval '2 days','${A}');
   insert into billing_candidate.adult_review_audit(membership_id,account_id,reviewer_id,action,recorded_at)
    values('${mid}','${B}','${A}','approved',now()-interval '2 days');
   insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at)
    values('${mid}','${B}',now()-interval '2 days',now()-interval '1 day');
   commit;`);
  const data=await extended('B');
  const fields=[['requested_at','reviewed_at','state'],['action','recorded_at'],['expires_at','verified_at']];
  for(const [i,key] of reviewFields.entries()){
   assert.equal(data[key].length,1);
   assert.deepEqual(Object.keys(data[key][0]).sort(),fields[i]);
  }
  assert.equal(data.billing_adult_review_requests[0].state,'approved');
  assert.equal(data.billing_adult_review_audit[0].action,'approved');
  assert.ok(Date.parse(data.billing_adult_eligibility[0].expires_at)<Date.now());
  const current=ok(await sessions.B.rpc('get_my_family_adult_review'),'expired status');
  assert.equal(current.state,'expired');
  const withdraw=who=>sessions[who].rpc('withdraw_family_adult_review',{p_membership:mid});
  assert.equal(ok(await withdraw('C'),'unrelated withdrawal'),false);
  assert.equal(ok(await withdraw('B'),'own withdrawal'),true);
  assert.equal(ok(await withdraw('B'),'repeated withdrawal'),false);
  console.log('PASS recorded approval, expired access, private review fields and subject-only withdrawal through signed-in RPC');
 }
 const verifyShared=customer?await (await import('./customer-closure/survivor-export.mjs')).seedSharedExport({sql,extended,A,B,C}):null;
 if(customer)(await import('./customer-closure/export-guard-local.mjs')).testExportGuard(sql,A,C);
 const previous=await extended('B');
 const owner=await extended('A');
 if(customer){
  for(const key of reviewFields)for(const report of [owner,householdBefore])assert.deepEqual(report[key],[]);
  assert.equal(previous.billing_adult_review_requests[0].state,'withdrawn');
  assert.equal(previous.billing_adult_review_audit[0].action,'approved');
  assert.deepEqual(previous.billing_adult_eligibility,[]);
 }
 assert.equal(owner.memories.length,1005);
 assert.equal(owner.ask_messages.length,1);
 assert.equal(owner.billing_family_seats[0].state,'accepted');
 const readSimple=label=>exporter(sessions[label]).exportUserData(actorIds[label],AbortSignal.timeout(30000));
 const standard=await readSimple('A');
 assert.equal(standard.memories.length,1005);
 console.log('PASS same database supports both owner exports, service-only log appends and current Ask rate counters');
 // End only the extra login at the server after household rows arrive.
 // No local sign-out event is delivered to the exporting client.
 for(const version of [1,3,9]){
  // v1 only reads owned households. v3 and v9 also read an adult's household.
  const label=version===1?'B':'C';
  const actor=actorIds[label];
  const collect=c=>version===1?exporter(c).exportUserData:version===3?exporter(c).exportPersonalAccountData:collectorFor(c);
  let ended=false,token;
  const extra=client(process.env.ANON_KEY,async(url,init)=>{
   const reply=await fetch(url,init);
   if(!ended&&reply.ok&&new URL(url).pathname==='/rest/v1/family_prayers'){
    const result=await admin.auth.admin.signOut(token,'local');
    if(result.error)throw Error('fixture sign-out failed');
    ended=true;
   }
   return reply;
  });
  const active=ok(await extra.auth.signInWithPassword(credentials[label]),'temporary export login').session;
  assert.equal(active.user.id,actor);
  token=active.access_token;
  const download=collect(extra);
  await assert.rejects(download(actor,AbortSignal.timeout(30000)),/data_export_unavailable/);
  assert.equal(ended,true);
  assert.equal(sql(`select count(*) from auth.sessions where user_id='${actor}'`),'1');
  const survivor=await collect(sessions[label])(actor,AbortSignal.timeout(30000));
  assert.ok(survivor.family_prayers.length>0);
  assert.deepEqual(survivor.family_prayers,version===1?previous.family_prayers:householdBefore.family_prayers);
  assert.equal(counts(),'1005|1|1|1|1|0');
  console.log('PASS server sign-out mid-export suppressed v'+version+' while original login retained its household');
 }
 const drill=process.env.SOLAPATH_RECOVERY_TEST==='1'?
  await (await import('./closure-restore-local.mjs')).capture({sql,actorIds,sessions,admin,ok,origin}):null;
 // Only the disposable owner is marked for this one guarded Edge function.
 if(!customer)ok(await admin.auth.admin.updateUserById(A,{app_metadata:{solapath_fixture:'deletion-v1'}}),'mark');
 const invoke=async(label,status,step,session=sessions[label])=>{
  const token=ok(await session.auth.getSession(),'session').session.access_token;
  const response=await fetch(origin+'/functions/v1/delete-account',{method:'POST',redirect:'error',
   headers:{apikey:process.env.ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({appVersion:'combined-local',userId:B}),signal:AbortSignal.timeout(20000)});
  const result=await response.json();
  if(status==='race'){
   if(response.status===200)assert.deepEqual(result,{ok:true});
   return response.status;
  }
  if(response.status!==status)throw Error('closure HTTP '+response.status+' expected '+status+' step '+(result?.step??'none'));
  if(step)assert.equal(result.step,step);
  if(status===200)assert.deepEqual(result,{ok:true});
 };
 if(!customer)await invoke('C',401);
 else {
  assert.equal(sql("select count(*) from auth.users where raw_app_meta_data ? 'solapath_fixture'"),'0');
  console.log('PASS customer handler with three unmarked users and both exports');
 }
 sql(`create function private.fail_combined_audit() returns trigger language plpgsql as $$begin raise exception 'test';end$$;
  create trigger test_stop before insert on public.account_deletion_audit for each row execute function private.fail_combined_audit();`);
 await invoke('A',500,'data');
 assert.equal(counts(),'1005|1|1|1|1|0');
 if(verifyShared)await verifyShared(false);
 assert.deepEqual((await extended('A')).memories,owner.memories);
 assert.deepEqual((await extended('C')).billing_family_seats,householdBefore.billing_family_seats);
 sql('drop trigger test_stop on public.account_deletion_audit;');
 console.log('PASS failed deletion kept owner data and seat available for download');
 // Change household ownership after the adult's request reads shared
 // prayers. A stale download must fail even though the adult still belongs.
 const closeDuring=async(reader,owner,download)=>{
  let completed=0, failure;
  duringDownload.set(reader,async()=>{
   try{
   if(customer&&owner==='A'){
    const outcomes=await Promise.all([invoke('A','race'),invoke('A','race',undefined,second)]);
    console.log('Concurrent closure HTTP',outcomes.join('/'),'audit count',sql('select count(*) from public.account_deletion_audit'));
    assert.ok(outcomes.filter(x=>x===200).length===1&&outcomes.every(x=>[200,401,409].includes(x)), 'concurrent closure HTTP '+outcomes.join('/'));
    assert.equal(sql('select count(*) from public.account_deletion_audit'),'1');
    assert.equal(sql('select count(*) from account_closure.in_flight'),'0');
    console.log('PASS overlapping closure requests from two logins, single audit',outcomes.join('/'));
   }else await invoke(owner,200);
   if(drill)await drill.closed(owner);
   completed++;
   }catch(e){failure=e; throw e;}
  });
  await assert.rejects(download,/data_export_unavailable/);
  if(failure)throw failure;
  assert.equal(completed,1);
  assert.equal(duringDownload.size,0);
 };
 // Keep a second login active throughout handoff. Its old credentials
 // must become unusable even if the other login never receives a reply.
 const second=client();
 const secondLogin=ok(await second.auth.signInWithPassword(credentials.A),'other login').session;
 assert.equal(secondLogin.user.id,A);
 assert.equal(sql("select count(*) from auth.sessions where user_id='"+A+"'"),'2');
 const secondExport=()=>exporter(second).exportUserData(A,AbortSignal.timeout(30000));
 assert.equal((await secondExport()).memories.length,1005);
 await closeDuring('C','A',()=>extended('C'));
 await assert.rejects(secondExport);
 const refresh=await second.auth.refreshSession({refresh_token:secondLogin.refresh_token});
 assert.ok(refresh.error && refresh.error.status===400 && !refresh.data.session);
 const password=await client().auth.signInWithPassword(credentials.A);
 assert.ok(password.error && password.error.status===400 && !password.data.session);
 assert.equal(sql("select count(*) from auth.refresh_tokens where user_id='"+A+"'"),'0');
 console.log('PASS second login lost export, refresh and password access after household handoff');
 assert.equal(counts(),'0|0|0|0|0|1');
 assert.equal(sql(`select (select count(*) from auth.users where id='${A}'),
  (select count(*) from auth.sessions where user_id='${A}'),
  (select count(*) from public.family_profiles where id='${family}' and profile_id='${C}'),
  (select count(*) from billing_candidate.family_seats where state='accepted'),
  (select count(*) from public.rate_limit_buckets where profile_id='${C}'),
  (select count(*) from public.ai_usage_log),(select count(*) from public.audit_trail),public.billing_release_enabled()`),'0|0|1|0|1|1|1|f');
 await invoke('A',401);
 await assert.rejects(extended('A'));
 await assert.rejects(readSimple('A'));
 if(verifyShared)await verifyShared(true);
 const next=await extended('C'),peer=await extended('B');
 if(customer){
  for(const key of reviewFields){
   assert.deepEqual(peer[key],previous[key]);
   assert.deepEqual(next[key],[]);
  }
  assert.equal(sql(`select count(*) from billing_candidate.adult_review_audit where account_id='${B}' and reviewer_id is null`),'1');
  console.log('PASS reviewer closure removed reviewer attribution without changing the other account’s download');
 }
 for(const name of ['ask_conversations','ask_messages','memories','billing_daily_usage']){
  assert.deepEqual(next[name],householdBefore[name]);
  assert.deepEqual(peer[name],previous[name]);
 }
 for(const name of ['family_walks','family_members','family_prayers'])assert.deepEqual(next[name],householdBefore[name]);
 assert.equal(next.billing_family_seats.length,0);
 assert.deepEqual((await readSimple('C')).ask_messages,next.ask_messages);
 assert.equal(sql("select count(*) from public.family_account_memberships where role='OWNER' and profile_id='"+C+"'"),'1');
 console.log('PASS ownership change suppressed the stale adult download and the retry returned the successor view');
 // B owns a separate household with no joined adult. Attempt a standard
 // export during closure. The previous result is never a fallback.
 const lone=sql("select id from public.family_profiles where profile_id='"+B+"'");
 assert.match(lone,/^[a-f0-9-]{36}$/);
 const alone=()=>sql('select '+['family_profiles','family_account_memberships','family_members','family_walks','family_prayers']
  .map((name,i)=>"(select count(*) from public."+name+" where "+(i?'family_profile_id':'id')+"='"+lone+"')").join(','));
 assert.equal(alone(),'1|1|1|1|1');
 if(!customer)ok(await admin.auth.admin.updateUserById(B,{app_metadata:{solapath_fixture:'deletion-v1'}}),'mark second');
 await closeDuring('B','B',()=>readSimple('B'));
 assert.equal(alone(),'0|0|0|0|0');
 await assert.rejects(extended('B'),/data_export_unavailable/);
 assert.equal(sql("select count(*) from auth.users where id='"+C+"'"),'1');
 assert.equal(sql("select count(*) from public.account_deletion_audit"),'2');
 if(customer){
  for(const table of ['adult_review_requests','adult_review_audit','family_adult_eligibility']){
   assert.equal(sql(`select count(*) from billing_candidate.${table} where account_id='${B}'`),'0');
  }
  console.log('PASS subject closure cleared the withdrawn decision and the prior approval audit');
 }
 const last=await extended('C');
 for(const name of ['family_profiles','family_members','family_walks','family_prayers','memories','ask_messages','billing_daily_usage'])
  assert.deepEqual(last[name],next[name]);
 if(drill)await drill.restore();
 if(verifyCounters)verifyCounters(C);
 ok(await sessions.C.auth.signOut({scope:'local'}),'sign out');
 console.log('PASS lone owner closure blocked the in-progress download, removed that household and preserved the other household');
 assert.equal(sql('select count(*) from auth.sessions'),'0');
 console.log('PASS owner closure removed 1005 memories, private chat, daily count and rate bucket, retired the seat, transferred the household once, preserved both peers at handoff and refused stale downloads');
}
