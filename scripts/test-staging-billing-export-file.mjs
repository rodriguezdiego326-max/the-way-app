import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {existingV4,INPUT} from '../tests/subscriptions/staging-export/billing/hosted-offline-fixture.mjs';
import {buildBillingFixture} from '../tests/subscriptions/staging-export/billing/hosted-model.mjs';
import {billingExpectation,verifyBillingExportFile} from './check-staging-billing-export-file.mjs';
let db,packet;
before(async()=>{const f=await existingV4();db=f.db;packet={manifest:{sourceCommit:'a'.repeat(40)},expected:buildBillingFixture(INPUT,f.options).expected};});
after(async()=>{await db?.close();});
const value=label=>({exported_at:new Date().toISOString(),export_manifest:{schema_version:5,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:Object.fromEntries(Object.entries(packet.expected[label]).map(([k,v])=>[k,v.length])),household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:'requester_registration_and_delivery_v1',billing_scope:'requester_billing_history_v1'},...structuredClone(packet.expected[label])});
for(const label of ['A','B','C'])test(label+' exact v5 file matches without claiming physical-device qualification',()=>{
 const r=verifyBillingExportFile(JSON.stringify(value(label),null,2),billingExpectation(packet,label));
 assert.equal(r.status,'SYNTHETIC_ARTIFACT_MATCH');assert.equal(r.categories,62);assert.equal(r.rows,label==='A'?4078:label==='B'?61:62);assert.equal(r.deviceQualification,'NOT_ESTABLISHED');assert.equal(r.fullA17Pass,false);
});
for(const [name,change] of [
 ['wrong version',v=>v.export_manifest.schema_version=4],['truncation',v=>v.billing_daily_usage.pop()],
 ['wrong billing value',v=>v.billing_daily_usage[0].used++],['private field',v=>v.billing_observations[0].signedPayload='PRIVATE_CANARY'],
 ['extra category',v=>v.other=[]],['stale file',v=>v.exported_at='2000-01-01T00:00:00.000Z'],
])test(name+' is rejected with no raw payload disclosure',()=>{
 const v=value('A');change(v);assert.throws(()=>verifyBillingExportFile(JSON.stringify(v,null,2),billingExpectation(packet,'A')),e=>e.message==='staging_billing_export_file_invalid'&&!JSON.stringify(e).includes('CANARY'));
});
test('another account file cannot satisfy the chosen account expectation',()=>assert.throws(()=>verifyBillingExportFile(JSON.stringify(value('B'),null,2),billingExpectation(packet,'A')),/staging_billing_export_file_invalid/));
test('source identity and unexpected expectation fields are rejected',()=>{
 for(const change of [e=>e.sourceIdentity['src/lib/dataExportBilling.ts']='0'.repeat(64),e=>e.password='PRIVATE_CANARY']){
  const e=billingExpectation(packet,'A');change(e);assert.throws(()=>verifyBillingExportFile(JSON.stringify(value('A'),null,2),e),/staging_billing_export_file_invalid/);
 }
});
test('duplicate JSON keys and noncanonical bytes cannot pass',()=>{
 const v=value('A'),raw=JSON.stringify(v,null,2),e=billingExpectation(packet,'A');
 for(const bad of [JSON.stringify(v),raw+'\n',raw.replace('"schema_version": 5','"schema_version": 4, "schema_version": 5')])assert.throws(()=>verifyBillingExportFile(bad,e),/staging_billing_export_file_invalid/);
});
