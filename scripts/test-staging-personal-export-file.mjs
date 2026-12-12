import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyPersonalExportFile} from './check-staging-personal-export-file.mjs';
import {FIXTURE_V3,personalSourceIdentity} from '../tests/subscriptions/staging-export/personal/hosted-model.mjs';
import {PROJECT,TABLES} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {readFileSync} from 'node:fs';
const contract=JSON.parse(readFileSync(new URL('../tests/subscriptions/staging-export/personal/projection-contract.json',import.meta.url)));
const names=[...TABLES.map(t=>t==='profiles'?'profile':t),...Object.keys(contract.categories)];
assert.equal(new Set(names).size,48);
const now=Date.parse('2026-12-12T09:00:00.000Z');
function fixture(){const rows=Object.fromEntries(names.map(x=>[x,[]]));return{
 expected:{schemaVersion:3,fixtureId:FIXTURE_V3,projectRef:PROJECT,actorLabel:'A',sourceCommit:'b'.repeat(40),sourceIdentity:personalSourceIdentity(),provenance:'reviewed_synthetic_fixture_expected_values',expectedRows:rows},
 value:{exported_at:new Date(now).toISOString(),export_manifest:{schema_version:3,scope:'listed_account_records',snapshot:'sequential_reads',household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',table_counts:Object.fromEntries(names.map(x=>[x,0]))},...structuredClone(rows)}};}
function check(value,expected){return verifyPersonalExportFile(JSON.stringify(value,null,2),expected,{now});}
test('a canonical synthetic file cannot claim hosted or device qualification',()=>{const {value,expected}=fixture();const r=check(value,expected);assert.equal(r.status,'SYNTHETIC_ARTIFACT_MATCH');assert.equal(r.fullA17Pass,false);assert.equal(r.hostedQualification,'NOT_ESTABLISHED');assert.equal(r.deviceQualification,'NOT_ESTABLISHED');});
for(const [name,mutate] of [
 ['unexpected field',(v)=>{v.access_token='DO_NOT_PRINT_TOKEN';}],
 ['extra row',(v)=>{v[names[0]].push({content:'DO_NOT_PRINT_PRIVATE'});}],
 ['missing category',(v)=>{delete v[names[0]];}],
 ['wrong count',(v)=>{v.export_manifest.table_counts[names[0]]=1;}],
 ['wrong scope',(v)=>{v.export_manifest.scope='all_account_data';}],
 ['old schema',(v)=>{v.export_manifest.schema_version=1;}],
 ['stale time',(v)=>{v.exported_at=new Date(now-86400001).toISOString();}],
 ['future time',(v)=>{v.exported_at=new Date(now+60001).toISOString();}],
 ['malformed time',(v)=>{v.exported_at='invalid';}],
 ['missing rows',(_,e)=>{delete e.expectedRows[names[0]];}],
 ['wrong target',(_,e)=>{e.projectRef='production';}],
 ['unrecognized actor',(_,e)=>{e.actorLabel='D';}],
 ['missing provenance',(_,e)=>{delete e.provenance;}],
 ['changed source',(_,e)=>{e.sourceIdentity['src/lib/dataExport.ts']='0'.repeat(64);}],
 ['invalid commit',(_,e)=>{e.sourceCommit='HEAD';}],
 ['extra expectation field',(_,e)=>{e.password='DO_NOT_PRINT_PASSWORD';}]
])test(name+' fails with a fixed sanitized classification',()=>{const{value,expected}=fixture();mutate(value,expected);assert.throws(()=>check(value,expected),{message:'staging_personal_export_file_invalid'});});
for(const raw of ['{','null','[]','{"access_token":"DO_NOT_PRINT_TOKEN"}', ' '.repeat(32*1024*1024+1)])test('malformed or oversized input is rejected without reflection: '+raw.length,()=>assert.throws(()=>verifyPersonalExportFile(raw,fixture().expected,{now}),{message:'staging_personal_export_file_invalid'}));
test('duplicate keys and noncanonical serialization cannot normalize into a pass',()=>{const{value,expected}=fixture();for(const raw of [JSON.stringify(value),JSON.stringify(value,null,2)+'\n',JSON.stringify(value,null,2).replace('{','{"exported_at":"forged",')])assert.throws(()=>verifyPersonalExportFile(raw,expected,{now}),{message:'staging_personal_export_file_invalid'});});
test('exact accepted timestamp boundaries',()=>{for(const delta of [-86400000,60000]){const{value,expected}=fixture();value.exported_at=new Date(now+delta).toISOString();assert.equal(check(value,expected).status,'SYNTHETIC_ARTIFACT_MATCH');}});
