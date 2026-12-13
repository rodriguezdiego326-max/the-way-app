import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {existingV5,INPUT} from '../tests/subscriptions/staging-export/community/hosted-offline-fixture.mjs';
import {buildFormerHouseholdFixture} from '../tests/subscriptions/staging-export/former-household/hosted-model.mjs';
import {v9Expectation,verifyV9ExportFile} from './check-staging-v9-export-file.mjs';
let db,packet;
before(async()=>{const f=await existingV5();db=f.db;packet={manifest:{sourceCommit:'cc5a9a4ee6e8e775beef617dfad2f9b1110223be'},expected:buildFormerHouseholdFixture(INPUT,f.baseline,f.options).expected};});
after(async()=>{await db?.close();});
const base=label=>({exported_at:new Date().toISOString(),export_manifest:{schema_version:7,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:Object.fromEntries(Object.entries(packet.expected[label]).map(([k,v])=>[k,v.length])),household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:'requester_registration_and_delivery_v1',billing_scope:'requester_billing_history_v1',community_scope:'requester_and_current_household_history_v1',former_household_scope:'requester_own_invitation_actions_outside_current_household_v1'},...structuredClone(packet.expected[label])});
function value(label){
 const v=base(label),m=v.export_manifest;
 m.schema_version=9;
 m.preference_scope='requester_existing_communication_preferences_v1';
 m.email_history_scope='requester_retained_email_enrollment_and_unsubscribe_test_v1';
 v.communication_preferences=(label==='A'?[['email',false],['in_app',false],['push',true]]:label==='B'?[['email',true]]:[]).map(([channel,opted_in])=>({channel,opted_in,updated_at:'2026-12-01T12:00:00+00:00'}));
 v.communication_email_enrollments=label==='C'?[]:[{enrolled_at:'2026-12-01T12:00:00+00:00',revoked_at:label==='B'?'2026-12-02T12:00:00+00:00':null}];
 v.communication_email_unsubscribe_tests=label==='C'?[]:[{issued_at:'2026-12-01T12:00:00+00:00',expires_at:'2026-12-03T12:00:00+00:00',used_at:label==='B'?'2026-12-02T12:00:00+00:00':null}];
 for(const k of ['communication_preferences','communication_email_enrollments','communication_email_unsubscribe_tests'])m.table_counts[k]=v[k].length;
 v.local_device_data={schema_version:1,scope:'this_device_only',pending_completed_transcription_cleanup:[]};
 return v;
}
for(const label of ['A','B','C'])test(label+' exact v9 file matches without claiming physical-device qualification',()=>{
 const r=verifyV9ExportFile(JSON.stringify(value(label),null,2),v9Expectation(packet,label));
 assert.equal(r.status,'SYNTHETIC_ARTIFACT_MATCH');assert.equal(r.categories,72);assert.equal(r.rows,label==='A'?6105:label==='B'?74:74);assert.equal(r.deviceQualification,'NOT_ESTABLISHED');assert.equal(r.fullA17Pass,false);
});
for(const [name,change] of [
 ['unexpected local job',v=>v.local_device_data.pending_completed_transcription_cleanup.push({job_id:'PRIVATE_CANARY'})],
 ['missing extension',v=>delete v.local_device_data],
 ['token leakage',v=>v.communication_email_unsubscribe_tests[0].token_hash='PRIVATE_CANARY'],
 ['altered preference',v=>v.communication_preferences[0].opted_in=true],
 ['wrong version',v=>v.export_manifest.schema_version=6],['truncation',v=>v.former_household_invitation_history.pop()],
 ['wrong own action',v=>v.former_household_invitation_history[0].issued_at='2026-01-05T00:00:00Z'],['private field',v=>v.former_household_invitation_history[0].invite_code='PRIVATE_CANARY'],
 ['extra category',v=>v.other=[]],['stale file',v=>v.exported_at='2000-01-01T00:00:00.000Z'],
])test(name+' is rejected with no raw payload disclosure',()=>{
 const v=value('A');change(v);assert.throws(()=>verifyV9ExportFile(JSON.stringify(v,null,2),v9Expectation(packet,'A')),e=>e.message==='staging_v9_export_file_invalid'&&!JSON.stringify(e).includes('CANARY'));
});
test('another account file cannot satisfy the chosen account expectation',()=>assert.throws(()=>verifyV9ExportFile(JSON.stringify(value('B'),null,2),v9Expectation(packet,'A')),/staging_v9_export_file_invalid/));
test('source identity and unexpected expectation fields are rejected',()=>{
 for(const change of [e=>e.sourceCommit='a'.repeat(40),e=>e.sourceIdentity['src/lib/dataExportFormerHousehold.ts']='0'.repeat(64),e=>e.password='PRIVATE_CANARY']){
  const e=v9Expectation(packet,'A');change(e);assert.throws(()=>verifyV9ExportFile(JSON.stringify(value('A'),null,2),e),/staging_v9_export_file_invalid/);
 }
});
test('duplicate JSON keys and noncanonical bytes cannot pass',()=>{
 const v=value('A'),raw=JSON.stringify(v,null,2),e=v9Expectation(packet,'A');
 for(const bad of [JSON.stringify(v),raw+'\n',raw.replace('"schema_version": 9','"schema_version": 6, "schema_version": 9')])assert.throws(()=>verifyV9ExportFile(bad,e),/staging_v9_export_file_invalid/);
});
