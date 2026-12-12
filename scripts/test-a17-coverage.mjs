import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {currentContract,staticConstant,buildCurrentCoverage,validateRetentionLedger,requireComplete} from './verify-a17-coverage.mjs';
import {assessCatalog} from './privacy-data-inventory.mjs';

const read=p=>readFileSync(p,'utf8'),json=p=>JSON.parse(read(p)),copy=x=>structuredClone(x);
const paths=['tests/subscriptions/evidence/A17-COVERAGE-CATALOG-2026-12-12.json','tests/subscriptions/staging-export/privacy-inventory-policy.json','tests/subscriptions/staging-export/retention-decision-register.json'];
const [catalog,policy,ledger]=paths.map(json),contract=currentContract();
const assess=c=>assessCatalog(c,contract.fields,contract.descriptors);

test('current inventory covers 48 source-backed categories, 429 fields and one non-exported membership prerequisite',()=>{
 const report=buildCurrentCoverage(catalog,policy,ledger);
 assert.equal(report.counts.relations,182);assert.equal(report.counts.hosted,71);
 assert.equal(report.counts.exportCategories,48);assert.equal(report.counts.exportFields,429);
 assert.equal(report.counts.accessPrerequisites,1);assert.equal(report.counts.missingExportTables,0);
 assert.equal(report.coverage.catalogPrerequisitesSatisfied,true);
 assert.equal(report.coverage.categories.find(c=>c.table==='family_profiles').ownerColumn,'id');
 assert.equal(report.relations.find(r=>r.relation==='public.family_account_memberships').exportedCategory,null);
 assert.equal(report.relations.find(r=>r.relation==='public.family_account_memberships').disposition,'access_prerequisite_not_exported');
 assert.equal(report.counts.unexportedProjectionReviewRelations,105);
 assert.equal(report.counts.referenceControlOrTestRelations,29);
 assert.equal(report.retention.openDecisions.length,15);
 assert.equal(report.releaseReady,false);assert.equal(report.coverage.fullAccountExport,false);
 assert.equal(report.coverage.expressionSemanticsVerified,false);
 assert.throws(()=>requireComplete(report),/a17_coverage_or_retention_incomplete/);
 assert.throws(()=>requireComplete({...report,overallQualification:'PASS',releaseReady:true}),/incomplete/);
});

test('explicit column grants qualify the selected projection without requiring a broad table grant',()=>{
 const row=catalog.tables.find(t=>t.table==='activity_notifications');
 assert.equal(row.authenticated_select,false);
 assert.equal(row.columns.find(c=>c.name==='actor_profile_id').authenticated_select,false);
 assert.deepEqual(assess(catalog).categories.find(c=>c.table===row.table).blockers,[]);
});
for(const column of ['id','recipient_profile_id','event_type'])test('missing selected-column grant is detected for '+column,()=>{
 const c=copy(catalog);c.tables.find(t=>t.table==='activity_notifications').columns.find(x=>x.name===column).authenticated_select=false;
 assert.ok(assess(c).categories.find(t=>t.table==='activity_notifications').blockers.includes('authenticated_read_grant_missing'));
});
test('anonymous permission on even an omitted column is reported',()=>{
 const c=copy(catalog);c.tables.find(t=>t.table==='activity_notifications').columns.find(x=>x.name==='actor_profile_id').anon_select=true;
 assert.ok(assess(c).categories.find(t=>t.table==='activity_notifications').blockers.includes('anonymous_column_select'));
});
test('widened personal grants cannot expose omitted actor or service fields unnoticed',()=>{
 const c=copy(catalog),t=c.tables.find(t=>t.table==='activity_notifications');t.authenticated_select=true;
 for(const column of t.columns)column.authenticated_select=true;
 assert.ok(assess(c).categories.find(t=>t.table==='activity_notifications').blockers.includes('unexpected_authenticated_column_access'));
});
test('a base wildcard read requires permission on every column when no table grant exists',()=>{
 const c=copy(catalog),t=c.tables.find(t=>t.table==='profiles');t.authenticated_select=false;
 assert.deepEqual(assess(c).categories.find(t=>t.table==='profiles').blockers,[]);
 t.columns.find(x=>x.name==='id').authenticated_select=false;
 assert.ok(assess(c).categories.find(t=>t.table==='profiles').blockers.includes('authenticated_read_grant_missing'));
});
test('profile-key preference tables are correctly assessed and reject changed key types',()=>{
 const result=assess(catalog);
 for(const table of ['activity_preferences','push_preferences']){
  const r=result.categories.find(c=>c.table===table);assert.equal(r.stableKey,'profile_id');assert.deepEqual(r.blockers,[]);
  const c=copy(catalog);c.tables.find(t=>t.table===table).columns.find(x=>x.name==='profile_id').type='text';
  assert.ok(assess(c).categories.find(t=>t.table===table).blockers.includes('owner_or_stable_key_missing'));
 }
});
test('missing membership role grant blocks the prerequisite without inventing an exported roster',()=>{
 const c=copy(catalog),t=c.tables.find(t=>t.table==='family_account_memberships');t.authenticated_select=false;
 t.columns.find(x=>x.name==='role').authenticated_select=false;
 const result=buildCurrentCoverage(c,policy,ledger);
 assert.equal(result.counts.exportCategories,48);assert.equal(result.coverage.catalogPrerequisitesSatisfied,false);
 assert.ok(result.coverage.catalogBlockers.includes('family_account_memberships:authenticated_read_grant_missing'));
});
test('missing categories, output fields and schema usage cannot silently pass current assessment',()=>{
 const c=copy(catalog);c.tables=c.tables.filter(t=>t.table!=='bible_notes');
 assert.ok(assess(c).missingTables.includes('bible_notes'));
 const missing=copy(catalog),table=missing.tables.find(t=>t.table==='sermon_transcripts');table.columns=table.columns.filter(c=>c.name!=='transcript');table.authenticated_schema_usage=false;
 const blockers=assess(missing).categories.find(c=>c.table==='sermon_transcripts').blockers;
 for(const b of ['export_field_missing','selected_field_missing','authenticated_read_grant_missing'])assert.ok(blockers.includes(b));
});
test('historical metadata without column observations cannot be promoted to the current catalog',()=>{
 assert.throws(()=>buildCurrentCoverage({...catalog,columnPrivilegesObserved:false},policy,ledger),/column_privileges_required/);
 const c=copy(catalog);delete c.tables[0].columns[0].authenticated_select;
 assert.throws(()=>buildCurrentCoverage(c,policy,ledger),/column_privileges_required/);
 assert.throws(()=>buildCurrentCoverage({...catalog,projectRef:'tmdozaxdvammarxsxjai'},policy,ledger),/column_privileges_required/);
});
test('unreviewed source projection and ownership drift are rejected',()=>{
 assert.throws(()=>currentContract(p=>read(p).replace(p.endsWith('dataExportPersonal.ts')?'"recipient_profile_id"':'NOT_PRESENT','"profile_id"')),/coverage_projection_contract_drift/);
 assert.throws(()=>currentContract(p=>p.endsWith('dataExport.ts')?read(p).replace("'memories', 'prayers'","'not_a_real_table', 'prayers'"):read(p)),/coverage_owner_unmapped/);
});
test('static parsing rejects executable expressions, duplicate keys and repeated declarations',()=>{
 assert.throws(()=>staticConstant('const X = getSecret();','X'),/nonliteral/);
 assert.throws(()=>staticConstant('const X = {owner:"a",owner:"b"};','X'),/duplicate_field/);
 assert.throws(()=>staticConstant('const X=[]; const X=[];','X'),/missing_or_duplicate_constant/);
 assert.throws(()=>staticConstant('const X={...other};','X'),/nonliteral/);
});
test('a missing parent projection cannot silently leave orphan export links',()=>{
 const personal=json('tests/subscriptions/staging-export/personal/projection-contract.json');
 const original=JSON.stringify(personal.categories,null,2);
 personal.categories.prayer_updates.parent[1]='missing_parent';
 const before=read('src/lib/dataExportPersonal.ts'),source=before.replace(original,JSON.stringify(personal.categories,null,2));
 assert.notEqual(source,before);
 assert.throws(()=>currentContract(p=>p.endsWith('projection-contract.json')?JSON.stringify(personal):p.endsWith('dataExportPersonal.ts')?source:read(p)),/coverage_parent_unmapped/);
});
test('every relation group and non-relational store has exactly one retention decision',()=>{
 const result=validateRetentionLedger(policy,ledger);assert.equal(result.openDecisions.length,15);assert.equal(result.approvedScheduleCount,0);
 for(const change of [d=>d.decisions.pop(),d=>d.decisions.push(copy(d.decisions[0])),d=>d.decisions[0].scope='store:unknown']){
  const d=copy(ledger);change(d);assert.throws(()=>validateRetentionLedger(policy,d),/scope_missing_or_duplicate/);
 }
});
test('a note, duration or approval flag cannot stand in for an approved and verified retention policy',()=>{
 for(const change of [d=>d.decisions[0].status='approved',d=>d.decisions[0].approvedSchedule={days:30},d=>d.decisions[0].approvalEvidence='approved',d=>d.decisions[0].disposalVerification='pass',d=>d.automaticPurgeEnabled=true]){
  const d=copy(ledger);change(d);assert.throws(()=>validateRetentionLedger(policy,d),/retention_unverified_approval|retention_ledger_invalid/);
 }
});
test('protected records and physical cache inspection cannot be relabeled as irrelevant',()=>{
 for(const scope of ['relation_group:billing_subject_records','relation_group:reference_content','store:export_cache_and_shares']){
  const d=copy(ledger);d.decisions.find(x=>x.scope===scope).status='not_applicable_to_account_export';
  assert.throws(()=>validateRetentionLedger(policy,d),/unreviewed_exclusion/);
 }
});
test('required evidence cannot be removed from an open decision',()=>{
 const d=copy(ledger);d.decisions.find(x=>x.status==='open').requiredEvidence=[];
 assert.throws(()=>validateRetentionLedger(policy,d),/decision_incomplete/);
});
test('current export policy cannot move a covered relation into the deferred list',()=>{
 const p=copy(policy),name='public.bible_notes';p.relationGroups.personal_export_v3.relations=p.relationGroups.personal_export_v3.relations.filter(r=>r!==name);
 p.relationGroups.additional_personal_records.relations.push(name);
 assert.throws(()=>buildCurrentCoverage(catalog,p,ledger),/coverage_policy_export_mismatch/);
});
test('strict CLI writes reviewable evidence but exits nonzero while coverage or retention is open',()=>{
 mkdirSync('out',{recursive:true});const dir=mkdtempSync(resolve('out/a17-coverage-test-'));
 try{
  const output=join(dir,'report.json');
  const r=spawnSync(process.execPath,['scripts/verify-a17-coverage.mjs',...paths,output,'--require-complete'],{encoding:'utf8',env:{...process.env,NODE_NO_WARNINGS:'1'}});
  assert.equal(r.status,1);assert.match(r.stderr,/a17_coverage_or_retention_incomplete/);
  const report=json(output);assert.equal(report.counts.exportCategories,48);assert.equal(report.overallQualification,'BLOCKED');assert.equal(report.releaseReady,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
