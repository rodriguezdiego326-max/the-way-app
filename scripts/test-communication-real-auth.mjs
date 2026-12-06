// Real local Supabase Auth + PostgREST. No hosted credentials or provider calls.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const url = process.env.API_URL;
assert.equal(url, 'http://127.0.0.1:54321', 'must target disposable local Supabase');
assert.ok(process.env.ANON_KEY && process.env.SERVICE_ROLE_KEY);
assert.equal(process.env.TEST_CONTAINER, 'supabase_db_build215auth');
const opts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const anon = createClient(url, process.env.ANON_KEY, opts);
const service = createClient(url, process.env.SERVICE_ROLE_KEY, opts);
const client = () => createClient(url, process.env.ANON_KEY, opts);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sql(query) {
  return execFileSync('docker', ['exec','-i',process.env.TEST_CONTAINER,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'], { input: query, encoding: 'utf8' }).trim();
}
function ok(response, label) {
  if (response.error) throw new Error(label + ': ' + (response.error.code ?? '') + ' ' + response.error.message);
  return response.data;
}
function denied(response, label) {
  assert.ok(response.error, label + ' unexpectedly succeeded');
  assert.ok(['42501','PGRST202','PGRST301','PGRST302'].includes(response.error.code), label + ': unexpected code ' + response.error.code);
}
function claims(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}
function withToken(token) {
  return createClient(url, process.env.ANON_KEY, { ...opts, global: { headers: { Authorization: 'Bearer ' + token } } });
}
function totp(secret) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let value = 0, bits = 0;
  const bytes = [];
  for (const char of secret.replace(/=+$/, '').toUpperCase()) {
    const index = alphabet.indexOf(char);
    assert.ok(index >= 0, 'invalid local TOTP secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6,'0');
}
async function createAccount(name, role) {
  const email = name + '-' + randomUUID() + '@example.com';
  const password = randomBytes(24).toString('base64url');
  const created = ok(await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { role: 'APP_OWNER' } }), 'create synthetic account');
  const id = created.user.id;
  assert.match(id,uuid);
  sql("insert into public.profiles(id,app_language) values ('"+id+"','en');" +
    (role ? "insert into private.app_admins(profile_id,active,role) values ('"+id+"',true,'"+role+"');" : ""));
  const c = client();
  const login = ok(await c.auth.signInWithPassword({email,password}), 'sign in');
  assert.equal(claims(login.session.access_token).aal, 'aal1');
  return { c, id, aal1: login.session.access_token };
}
async function elevate(account) {
  const enrolled = ok(await account.c.auth.mfa.enroll({factorType:'totp',friendlyName:'CI only'}),'enroll TOTP');
  // Avoid generating a code at the end of its 30-second validity window.
  const remaining = 30000 - Date.now() % 30000;
  if (remaining < 4000) await delay(remaining+100);
  ok(await account.c.auth.mfa.challengeAndVerify({factorId:enrolled.id,code:totp(enrolled.totp.secret)}),'verify TOTP');
  const { session } = ok(await account.c.auth.getSession(),'read verified session');
  const jwt = claims(session.access_token);
  assert.equal(jwt.aal,'aal2');
  assert.match(jwt.session_id,uuid);
  assert.equal(sql("select aal::text from auth.sessions where id='"+jwt.session_id+"' and user_id='"+account.id+"';"),'aal2');
  return { token: session.access_token, sessionId: jwt.session_id };
}
async function assertOwnerDenied(c,label) {
  for (const [name,args] of [
    ['app_owner_overview',{}],
    ['app_owner_insights',{}],
    ['communication_global_status',{}],
    ['communication_global_set_paused',{p_paused:false,p_expected_generation:null,p_confirm:true}],
    ['communication_audit_history',{}],
    ['communication_admin_report',{}],
    ['communication_reconciliation_queue',{}],
    ['communication_reconciliation_record',{p_source_kind:'external',p_source_id:randomUUID(),p_expected_status:'unknown',p_disposition:'inconclusive',p_confirm:true}],
  ]) denied(await c.rpc(name,args),label+' '+name);
}
const owner = await createAccount('owner','APP_OWNER');
const member = await createAccount('member',null);
const church = await createAccount('church','CHURCH_ADMIN');
await assertOwnerDenied(anon,'anonymous');
await assertOwnerDenied(owner.c,'AAL1 owner');
const memberMfa = await elevate(member);
const churchMfa = await elevate(church);
await assertOwnerDenied(withToken(memberMfa.token),'AAL2 member with forged user metadata');
await assertOwnerDenied(withToken(churchMfa.token),'AAL2 church administrator');
const ownerMfa = await elevate(owner);
const c = withToken(ownerMfa.token);
await assertOwnerDenied(withToken(owner.aal1),'old AAL1 JWT');
console.log('PASS: real JWT role and MFA denial');
const overview=ok(await c.rpc('app_owner_overview'),'owner account overview');
assert.equal(overview.scope,'app_owner');
assert.equal(overview.schema_version,1);
assert.equal(overview.registered_accounts,3);
assert.equal(overview.profiles_created,3);
assert.equal(overview.onboarding_completed,3);
assert.equal(overview.onboarding_incomplete,0);
assert.equal(overview.registrations_7d,3);
assert.equal(overview.recent_signins_7d,3);
assert.equal(overview.activity_measure,'last_sign_in');
assert.equal(overview.new_telemetry_enabled,false);
assert.ok(!JSON.stringify(overview).includes(owner.id));
console.log('PASS: aggregate account overview via real local Auth');
const insights=ok(await c.rpc('app_owner_insights'),'owner insights');
assert.equal(insights.privacy,'fixed_bands_v1');
assert.deepEqual(insights.engagement,{bible_accounts:'lt5',walk_accounts:'lt5',study_accounts:'lt5'});
assert.deepEqual(insights.community,{church_accounts:'lt5',represented_churches:'lt5',group_accounts:'lt5',circle_accounts:'lt5',publishing_churches:'lt5'});
assert.equal(insights.operations.campaigns_paused,true);
assert.equal(insights.operations.production_email_enabled,false);
assert.equal(insights.operations.production_push_enabled,false);
assert.equal(insights.operations.service_uptime_measured,false);
assert.equal(insights.operations.provider_delivery_verified,false);
assert.ok(!JSON.stringify(insights).includes(owner.id));
console.log('PASS: real local Auth insights, coarse ranges and production lock indicators');

let state = ok(await c.rpc('communication_global_status'),'owner AAL2 status');
assert.equal(state.paused,true);
assert.equal(state.production_email_enabled,false);
assert.equal(state.production_push_enabled,false);
const oldGeneration = state.generation;
state = ok(await c.rpc('communication_global_set_paused',{p_paused:false,p_expected_generation:oldGeneration,p_confirm:true}),'resume');
assert.equal(state.paused,false);
assert.equal(state.production_email_enabled,false);
assert.equal(state.production_push_enabled,false);
// Create real, nonempty previews before pause. Verify the corrected cleanup
// actually removes authorizations rather than just succeeding on empty tables.
const draft = randomUUID();
ok(await c.rpc('communication_preferences_set',{p_channel:'in_app',p_opted_in:true}),'consent');
ok(await c.rpc('communication_draft_save',{p_id:draft,p_revision:0,p_channel:'in_app',p_audience:'all',p_title_en:'CI test',p_body_en:'Body',p_title_es:'Prueba',p_body_es:'Texto'}),'draft');
const preview = ok(await c.rpc('communication_campaign_preview',{p_draft_id:draft,p_revision:1}),'preview');
ok(await c.rpc('communication_campaign_prepare',{p_draft_id:draft,p_revision:1,p_preview_id:preview.preview_id,p_confirm:true}),'prepare');
const review = ok(await c.rpc('communication_in_app_publication_review',{p_draft_id:draft,p_revision:1}),'publication review');
assert.equal(sql("select count(*) from private.communication_in_app_publication_previews;"),'1');
// Push review fixture uses a distinct synthetic draft and a valid-looking token;
// no provider integration is installed or invoked.
const pushDraft = randomUUID();
sql("insert into public.push_preferences(profile_id,push_enabled) values ('"+owner.id+"',true); insert into public.push_devices(id,profile_id,installation_id,platform,environment,enabled,token) values (gen_random_uuid(),'"+owner.id+"',gen_random_uuid(),'ios','production',true,repeat('a',64));");
ok(await c.rpc('communication_preferences_set',{p_channel:'push',p_opted_in:true}),'push consent');
ok(await c.rpc('communication_draft_save',{p_id:pushDraft,p_revision:0,p_channel:'push',p_audience:'all',p_title_en:'CI push',p_body_en:'Body',p_title_es:'Prueba',p_body_es:'Texto'}),'push draft');
const pushPreview = ok(await c.rpc('communication_campaign_preview',{p_draft_id:pushDraft,p_revision:1}),'push preview');
ok(await c.rpc('communication_campaign_prepare',{p_draft_id:pushDraft,p_revision:1,p_preview_id:pushPreview.preview_id,p_confirm:true}),'push plan');
ok(await c.rpc('communication_push_review',{p_draft_id:pushDraft,p_revision:1}),'push review');
assert.equal(sql("select count(*) from private.communication_push_reviews;"),'1');
state = ok(await c.rpc('communication_global_set_paused',{p_paused:true,p_expected_generation:null,p_confirm:true}),'pause');
assert.equal(sql("select count(*) from private.communication_in_app_publication_previews;"),'0');
assert.equal(sql("select count(*) from private.communication_push_reviews;"),'0');
denied(await c.rpc('communication_in_app_publication_arm',{p_preview_id:review.preview_id,p_confirm:true}),'paused stale authorization');
assert.equal(state.paused,true);
const stale = await c.rpc('communication_global_set_paused',{p_paused:false,p_expected_generation:oldGeneration,p_confirm:true});
assert.equal(stale.error?.code,'22023','stale resume must be rejected explicitly');
assert.equal(stale.error?.message,'refresh_global_control_required');
const afterStale = ok(await c.rpc('communication_global_status'),'status after stale resume');
assert.equal(afterStale.paused,true);
assert.equal(afterStale.generation,state.generation);
const audit = ok(await c.rpc('communication_audit_history',{p_channel:'control'}),'read control audit');
assert.equal(audit.events.length,2);
assert.deepEqual(audit.events.map(x=>x.event_type),['campaign_paused','campaign_resumed']);
assert.ok(audit.events.every(x=>x.actor_id===owner.id));
// Names are only current App Owner labels and do not replace immutable IDs.
sql("update public.profiles set display_name='CI Owner' where id='"+owner.id+"';");
const named = ok(await c.rpc('communication_audit_history',{p_channel:'control',p_actor:owner.id,p_limit:1}),'named audit');
assert.equal(named.events.length,1);
assert.equal(named.events[0].actor_display_name,'CI Owner');
assert.equal(named.events[0].campaign_owner_display_name,'CI Owner');
assert.equal(named.events[0].actor_id,owner.id);
assert.ok(named.next_before_id);
const older = ok(await c.rpc('communication_audit_history',{p_channel:'control',p_actor:owner.id,p_limit:1,p_before_id:named.next_before_id}),'named older page');
assert.equal(older.events[0].actor_id,owner.id);
assert.equal(older.events[0].actor_display_name,'CI Owner');
assert.notEqual(older.events[0].id,named.events[0].id);
sql("update public.profiles set display_name='Renamed Owner' where id='"+owner.id+"';");
const renamed = ok(await c.rpc('communication_audit_history',{p_channel:'control',p_limit:1}),'renamed owner');
assert.equal(renamed.events[0].actor_display_name,'Renamed Owner');
assert.equal(renamed.events[0].id,named.events[0].id);
sql("update public.profiles set display_name='private@example.invalid' where id='"+owner.id+"';");
const suppressed = ok(await c.rpc('communication_audit_history',{p_channel:'control',p_limit:1}),'unsafe label fallback');
assert.equal(suppressed.events[0].actor_display_name,null);
assert.equal(suppressed.events[0].campaign_owner_display_name,null);
sql("update public.profiles set display_name='Ordinary Member' where id='"+member.id+"';");
const other = ok(await c.rpc('communication_audit_history',{p_actor:member.id}),'unrelated actor filter');
assert.equal(other.events.length,0);
assert.ok(!JSON.stringify(other).includes('Ordinary Member'));
console.log('PASS: named audit pagination, current-name semantics, unsafe name suppression and no unrelated profile lookup');
denied(await c.rpc('communication_external_set_enabled',{p_enabled:true}),'paused external enable');
denied(await c.rpc('communication_external_record',{p_id:randomUUID(),p_owner_id:owner.id,p_status:'accepted'}),'owner service-only outcome');
await assertOwnerDenied(service,'service role cannot use owner RPC');
for (const table of ['communication_audit_events','communication_global_control','communication_owner_test_guard']) {
  const r = await c.schema('private').from(table).select('*');
  assert.ok(r.error,'private schema unexpectedly exposed: '+table);
}
const report = ok(await c.rpc('communication_admin_report'),'owner report');
assert.equal(report.paused,true);
assert.equal(report.active_drafts,2);
assert.equal(report.current_plans,2);
assert.equal(report.publications_30d,0);
assert.equal(report.rehearsals_30d,0);
assert.equal(report.retention_review_days,365);
assert.equal(report.automatic_purge_enabled,false);
assert.equal(report.production_email_enabled,false);
assert.equal(report.production_push_enabled,false);
const queue = ok(await c.rpc('communication_reconciliation_queue'),'owner queue');
assert.equal(queue.total,0);
assert.deepEqual(queue.attempts,[]);
const invalidReview = await c.rpc('communication_reconciliation_record',{p_source_kind:'external',p_source_id:randomUUID(),p_expected_status:'unknown',p_disposition:'inconclusive',p_confirm:true});
assert.equal(invalidReview.error?.code,'22023');
assert.equal(invalidReview.error?.message,'refresh_unresolved_attempt_required');
// Real local HTTP RPC round trip with a synthetic claim; no provider call.
const emailDraft = randomUUID();
const control = ok(await c.rpc('communication_global_status'),'control before investigation test');
ok(await c.rpc('communication_global_set_paused',{p_paused:false,p_expected_generation:control.generation,p_confirm:true}),'local resume');
ok(await c.rpc('communication_preferences_set',{p_channel:'email',p_opted_in:true}),'local email consent');
ok(await c.rpc('communication_draft_save',{p_id:emailDraft,p_revision:0,p_channel:'email',p_audience:'all',p_title_en:'CI test',p_body_en:'Body',p_title_es:'Prueba',p_body_es:'Texto'}),'local email draft');
ok(await c.rpc('communication_external_set_enabled',{p_enabled:true}),'local test enable');
const attempt = ok(await c.rpc('communication_external_reserve',{p_draft_id:emailDraft,p_revision:1,p_language:'en',p_installation_id:null,p_confirm:true}),'local reservation');
const claim = ok(await service.rpc('communication_external_claim',{p_id:attempt.id,p_owner_id:owner.id}),'synthetic service claim');
assert.ok(claim);
assert.equal(ok(await service.rpc('communication_external_record',{p_id:attempt.id,p_owner_id:owner.id,p_status:'unknown'}),'synthetic unknown'),true);
ok(await c.rpc('communication_global_set_paused',{p_paused:true,p_expected_generation:null,p_confirm:true}),'local final pause');
const request = {p_source_kind:'external',p_source_id:attempt.id,p_expected_status:'unknown',p_disposition:'no_send_evidence',p_confirm:true};
const first = ok(await c.rpc('communication_reconciliation_record',request),'record local review');
assert.equal(first.created,true);
assert.equal(first.guard_retained,true);
const repeated = ok(await c.rpc('communication_reconciliation_record',request),'repeat local review');
assert.equal(repeated.created,false);
assert.equal(repeated.id,first.id);
const afterReview = ok(await c.rpc('communication_reconciliation_queue'),'local unresolved queue');
assert.equal(afterReview.total,1);
assert.equal(afterReview.attempts[0].status,'unknown');
assert.equal(afterReview.attempts[0].latest_review.disposition,'no_send_evidence');
assert.equal(afterReview.recent_reviews.length,1);
assert.equal(sql("select count(*) from private.communication_owner_test_guard where source_id='"+attempt.id+"';"),'1');
assert.equal(ok(await c.rpc('communication_global_status'),'final pause').paused,true);
console.log('PASS: real PostgREST reporting, retention review and reconciliation authorization');
console.log('PASS: real PostgREST owner RPCs, service separation, audit attribution and production locks');

// Exercise actual PostgREST ownership policies using the minimal disposable
// fixture and the same guarded profile writes as the app. Production policies
// were inspected read-only; no real accounts or transactional senders involved.
sql(`alter table public.profiles add column life_stage text,add column season text,add column preferred_translation text,add column theological_depth text,add column available_time_minutes integer,add column bible_familiarity text,add column memory_enabled boolean not null default true,add column guide_completed_at timestamptz,add column ai_processing_consent boolean not null default false;
 grant select,insert,update on public.profiles to authenticated;
 create policy select_own_profile on public.profiles for select to authenticated using(auth.uid()=id);
 create policy insert_own_profile on public.profiles for insert to authenticated with check(auth.uid()=id);
 create policy update_own_profile on public.profiles for update to authenticated using(auth.uid()=id) with check(auth.uid()=id);`);
// DDL changes are committed before PostgREST refreshes its schema cache.
sql("NOTIFY pgrst, 'reload schema';");
const setupMember=withToken(memberMfa.token);
// Wait for the actual new column to be visible over HTTP, not a fixed sleep
// or a relaxed assertion. Only the disposable schema cache may be retried.
let schemaReady=false;
for(let i=0;i<20;i++){
 const probe=await setupMember.from('profiles').select('available_time_minutes').eq('id',member.id).maybeSingle();
 if(!probe.error){schemaReady=true;break;}
 if(!['PGRST204','42703'].includes(probe.error.code))throw Error('profile schema probe: '+probe.error.code);
 await delay(500);
}
assert.ok(schemaReady,'profile fixture schema cache did not refresh');
const payload={display_name:'Synthetic setup',life_stage:null,season:null,preferred_translation:'WEB',theological_depth:'simple',available_time_minutes:7,bible_familiarity:null,memory_enabled:false,app_language:'en',onboarding_completed:true};
const otherProfile=ok(await setupMember.from('profiles').select('id').eq('id',owner.id).maybeSingle(),'cross account read');
assert.equal(otherProfile,null);
const otherUpdate=ok(await setupMember.from('profiles').update(payload).eq('id',owner.id).eq('onboarding_completed',false).select('id').maybeSingle(),'cross account update');
assert.equal(otherUpdate,null);
denied(await setupMember.from('profiles').insert({...payload,id:owner.id}),'cross account insert');
sql("update public.profiles set onboarding_completed=false,ai_processing_consent=true,guide_completed_at=now() where id='"+member.id+"';");
const beforeSetup=ok(await setupMember.from('profiles').select('*').eq('id',member.id).maybeSingle(),'read incomplete');
const completedSetup=ok(await setupMember.from('profiles').update(payload).eq('id',member.id).eq('onboarding_completed',false).select('*').maybeSingle(),'complete incomplete profile');
assert.equal(completedSetup.onboarding_completed,true);
assert.equal(completedSetup.memory_enabled,false);
assert.equal(completedSetup.ai_processing_consent,true);
assert.equal(completedSetup.guide_completed_at,beforeSetup.guide_completed_at);
const secondSetup=ok(await setupMember.from('profiles').update({...payload,display_name:'Must not overwrite'}).eq('id',member.id).eq('onboarding_completed',false).select('*').maybeSingle(),'repeat conditional completion');
assert.equal(secondSetup,null);
assert.equal(ok(await setupMember.from('profiles').select('display_name').eq('id',member.id).single(),'preserved completed profile').display_name,'Synthetic setup');
const fresh=await createAccount('new-setup',null);
sql("delete from public.profiles where id='"+fresh.id+"';");
const freshSaved=ok(await fresh.c.from('profiles').insert({...payload,id:fresh.id,guide_completed_at:null}).select('*').maybeSingle(),'new profile');
assert.equal(freshSaved.id,fresh.id);
assert.equal(freshSaved.ai_processing_consent,false);
assert.equal(freshSaved.memory_enabled,false);
console.log('PASS: real local PostgREST profile ownership and guarded onboarding recovery');

// Prove the existing JWT cannot bypass real session revocation. Sign out
// locally via real GoTrue; verify session removed rather than just clearing client state.
ok(await owner.c.auth.signOut({scope:'global'}),'revoke owner session');
assert.equal(sql("select count(*) from auth.sessions where id='"+ownerMfa.sessionId+"';"),'0');
await assertOwnerDenied(c,'revoked owner JWT');
console.log('PASS: stale real AAL2 JWT rejected after session revocation');
