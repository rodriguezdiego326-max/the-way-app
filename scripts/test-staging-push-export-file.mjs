import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {existingFixture,INPUT,record} from '../tests/subscriptions/staging-export/personal/hosted-offline-fixture.mjs';
import {buildPushFixture,contract} from '../tests/subscriptions/staging-export/push/hosted-model.mjs';
import {pushExpectation,verifyPushExportFile} from './check-staging-push-export-file.mjs';
let db,packet;
before(async()=>{const f=await existingFixture();db=f.db;packet={manifest:{sourceCommit:'a'.repeat(40)},expected:buildPushFixture(INPUT,{personalBaseline:f.baseline,record})};});
after(async()=>{await db?.close();});
const value=label=>({exported_at:new Date().toISOString(),export_manifest:{schema_version:4,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:Object.fromEntries(Object.entries(packet.expected[label]).map(([k,v])=>[k,v.length])),household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:contract.scope},...structuredClone(packet.expected[label])});
for(const label of ['A','B','C'])test(label+' exact v4 file matches without claiming physical-device qualification',()=>{
 const r=verifyPushExportFile(JSON.stringify(value(label),null,2),pushExpectation(packet,label));
 assert.equal(r.status,'SYNTHETIC_ARTIFACT_MATCH');assert.equal(r.categories,50);assert.equal(r.rows,label==='A'?3062:50);assert.equal(r.deviceQualification,'NOT_ESTABLISHED');assert.equal(r.fullA17Pass,false);
});
for(const [name,change] of [
 ['wrong version',v=>v.export_manifest.schema_version=3],['truncation',v=>v.push_devices.pop()],
 ['wrong push value',v=>v.push_deliveries[0].attempt_count++],['private field',v=>v.push_devices[0].token='PRIVATE_CANARY'],
 ['extra category',v=>v.other=[]],['stale file',v=>v.exported_at='2000-01-01T00:00:00.000Z'],
])test(name+' is rejected with no raw payload disclosure',()=>{
 const v=value('A');change(v);assert.throws(()=>verifyPushExportFile(JSON.stringify(v,null,2),pushExpectation(packet,'A')),e=>e.message==='staging_push_export_file_invalid'&&!JSON.stringify(e).includes('CANARY'));
});
test('another account file cannot satisfy the chosen account expectation',()=>assert.throws(()=>verifyPushExportFile(JSON.stringify(value('B'),null,2),pushExpectation(packet,'A')),/staging_push_export_file_invalid/));
test('source identity and unexpected expectation fields are rejected',()=>{
 for(const change of [e=>e.sourceIdentity['src/lib/dataExportPush.ts']='0'.repeat(64),e=>e.password='PRIVATE_CANARY']){
  const e=pushExpectation(packet,'A');change(e);assert.throws(()=>verifyPushExportFile(JSON.stringify(value('A'),null,2),e),/staging_push_export_file_invalid/);
 }
});
test('duplicate JSON keys and noncanonical bytes cannot pass',()=>{
 const v=value('A'),raw=JSON.stringify(v,null,2),e=pushExpectation(packet,'A');
 for(const bad of [JSON.stringify(v),raw+'\n',raw.replace('"schema_version": 4','"schema_version": 3, "schema_version": 4')])assert.throws(()=>verifyPushExportFile(bad,e),/staging_push_export_file_invalid/);
});
