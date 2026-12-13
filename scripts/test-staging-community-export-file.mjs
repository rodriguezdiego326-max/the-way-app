import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {existingV5,INPUT} from '../tests/subscriptions/staging-export/community/hosted-offline-fixture.mjs';
import {buildCommunityFixture} from '../tests/subscriptions/staging-export/community/hosted-model.mjs';
import {communityExpectation,verifyCommunityExportFile} from './check-staging-community-export-file.mjs';
let db,packet;
before(async()=>{const f=await existingV5();db=f.db;packet={manifest:{sourceCommit:'a'.repeat(40)},expected:buildCommunityFixture(INPUT,f.baseline,f.options).expected};});
after(async()=>{await db?.close();});
const value=label=>({exported_at:new Date().toISOString(),export_manifest:{schema_version:6,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:Object.fromEntries(Object.entries(packet.expected[label]).map(([k,v])=>[k,v.length])),household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',push_scope:'requester_registration_and_delivery_v1',billing_scope:'requester_billing_history_v1',community_scope:'requester_and_current_household_history_v1'},...structuredClone(packet.expected[label])});
for(const label of ['A','B','C'])test(label+' exact v6 file matches without claiming physical-device qualification',()=>{
 const r=verifyCommunityExportFile(JSON.stringify(value(label),null,2),communityExpectation(packet,label));
 assert.equal(r.status,'SYNTHETIC_ARTIFACT_MATCH');assert.equal(r.categories,68);assert.equal(r.rows,label==='A'?5089:label==='B'?68:69);assert.equal(r.deviceQualification,'NOT_ESTABLISHED');assert.equal(r.fullA17Pass,false);
});
for(const [name,change] of [
 ['wrong version',v=>v.export_manifest.schema_version=4],['truncation',v=>v.community_circles.pop()],
 ['wrong community value',v=>v.community_circles[0].name+='changed'],['private field',v=>v.community_family_invitations[0].invite_code='PRIVATE_CANARY'],
 ['extra category',v=>v.other=[]],['stale file',v=>v.exported_at='2000-01-01T00:00:00.000Z'],
])test(name+' is rejected with no raw payload disclosure',()=>{
 const v=value('A');change(v);assert.throws(()=>verifyCommunityExportFile(JSON.stringify(v,null,2),communityExpectation(packet,'A')),e=>e.message==='staging_community_export_file_invalid'&&!JSON.stringify(e).includes('CANARY'));
});
test('another account file cannot satisfy the chosen account expectation',()=>assert.throws(()=>verifyCommunityExportFile(JSON.stringify(value('B'),null,2),communityExpectation(packet,'A')),/staging_community_export_file_invalid/));
test('source identity and unexpected expectation fields are rejected',()=>{
 for(const change of [e=>e.sourceIdentity['src/lib/dataExportCommunity.ts']='0'.repeat(64),e=>e.password='PRIVATE_CANARY']){
  const e=communityExpectation(packet,'A');change(e);assert.throws(()=>verifyCommunityExportFile(JSON.stringify(value('A'),null,2),e),/staging_community_export_file_invalid/);
 }
});
test('duplicate JSON keys and noncanonical bytes cannot pass',()=>{
 const v=value('A'),raw=JSON.stringify(v,null,2),e=communityExpectation(packet,'A');
 for(const bad of [JSON.stringify(v),raw+'\n',raw.replace('"schema_version": 6','"schema_version": 5, "schema_version": 6')])assert.throws(()=>verifyCommunityExportFile(bad,e),/staging_community_export_file_invalid/);
});
