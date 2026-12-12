import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {declarations,clientReferences,exportFields,assessCatalog,buildInventory,STAGING_REF} from './privacy-data-inventory.mjs';
const catalog=JSON.parse(readFileSync('tests/subscriptions/evidence/A17-V2-CATALOG-2026-12-11.json'));
const policy=JSON.parse(readFileSync('tests/subscriptions/staging-export/privacy-inventory-policy.json'));
const copy=x=>structuredClone(x);
test('observed V2 catalog cannot qualify an export with sixteen absent tables',()=>{
 const r=assessCatalog(catalog);assert.equal(r.categories.length,20);assert.equal(r.missingTables.length,16);
 assert.equal(r.readyForLiveExport,false);assert.equal(r.hostedQualification,'NOT_RUN');
 assert.deepEqual(r.categories.filter(x=>x.present).map(x=>x.table).sort(),['family_members','family_profiles','family_walks','profiles']);
 assert.deepEqual(r.categories.find(x=>x.table==='profiles').omittedColumns,['id']);
});
test('every scanned relation has exactly one reviewed disposition and exact source digests',()=>{
 const r=buildInventory(catalog,policy);
 assert.equal(r.counts.relations,182);assert.equal(r.counts.hosted,24);
 assert.equal(r.overallQualification,'BLOCKED');assert.equal(r.releaseReady,false);
 assert.ok(r.sources.every(x=>/^[a-f0-9]{64}$/.test(x.sha256)));
 assert.equal(new Set(r.sources.map(x=>x.path)).size,r.sources.length);
 assert.equal(r.relations.filter(r=>r.exportedCategory).length,20);
 assert.equal(r.relations.filter(r=>r.group==='absent_diagnostic_probe').length,6);
 assert.equal(r.nonRelationalStores.length,6);
});
test('new or multiply classified source relations block inventory generation',()=>{
 const missing=copy(policy);missing.relationGroups.current_export.relations.shift();
 assert.throws(()=>buildInventory(catalog,missing),/inventory_relation_review_missing/);
 const twice=copy(policy);twice.relationGroups.reference_content.relations.push('public.profiles');
 assert.throws(()=>buildInventory(catalog,twice),/inventory_relation_review_missing_or_duplicated/);
});
test('unknown retired and production project catalog inputs are rejected',()=>{
 for(const ref of ['tmdozaxdvammarxsxjai','ovtkhdsvbkvqjbkujrqw','',null])assert.throws(()=>assessCatalog({...catalog,projectRef:ref}),/inventory_catalog_invalid/);
});
test('duplicate catalog relations and malformed metadata are rejected',()=>{
 assert.throws(()=>assessCatalog({...catalog,tables:[...catalog.tables,catalog.tables[0]]}),/inventory_catalog_invalid/);
 assert.throws(()=>assessCatalog({...catalog,tables:null}),/inventory_catalog_invalid/);
 assert.throws(()=>assessCatalog({...catalog,schemaVersion:2}),/inventory_catalog_invalid/);
});
for(const [name,patch,reason] of [
 ['RLS disabled',{rls:false},'table_rls_missing'],['anonymous select',{anon_select:true},'anonymous_select'],
 ['missing grant',{authenticated_select:false},'authenticated_read_grant_missing'],
 ['missing schema usage',{authenticated_schema_usage:false},'authenticated_read_grant_missing'],
 ['missing policies',{policies:[]},'select_policy_missing'],['view substitution',{kind:'v'},'table_rls_missing'],
 ['unstable key',{primary_key:[]},'owner_or_stable_key_missing'],
])test(name+' blocks catalog preparation',()=>{
 const input=copy(catalog);Object.assign(input.tables.find(t=>t.table==='profiles'),patch);
 assert.ok(assessCatalog(input).categories.find(c=>c.table==='profiles').blockers.includes(reason));
});
test('missing allowlisted fields are explicit rather than silently omitted',()=>{
 const input=copy(catalog);input.tables.find(t=>t.table==='profiles').columns=[];
 const profile=assessCatalog(input).categories.find(c=>c.table==='profiles');
 assert.ok(profile.blockers.includes('export_field_missing'));assert.ok(profile.missingFields.includes('app_language'));
});
test('even a complete-looking catalog cannot assert RLS semantics or device qualification',()=>{
 const fields=exportFields(),tables=Object.entries(fields).map(([category,names])=>({schema:'public',table:category==='profile'?'profiles':category,
  kind:'r',rls:true,anon_select:false,authenticated_select:true,authenticated_schema_usage:true,
  columns:names.map(name=>({name})),policies:[{command:'r',roles:['authenticated'],using_expression:'true'}]}));
 const r=assessCatalog({schemaVersion:1,projectRef:STAGING_REF,observation:'catalog_metadata_only',tables});
 assert.equal(r.missingTables.length,0);assert.equal(r.readyForLiveExport,false);assert.equal(r.expressionSemanticsVerified,false);
 assert.ok(r.blockers.includes('hosted_actor_isolation_not_verified'));
});
test('source declaration ledger distinguishes schemas and ignores comments and ordinary SQL strings',()=>{
 const sql=`-- create table public.fake(id int);\n/* outer /* nested */ create table fake2(id int); */\nselect 'create table fake3(id int)';
  create table public.a(id uuid); do $$ begin create table private.b(id uuid); end $$;
  create or replace view billing_candidate.c as select 1;`;
 assert.deepEqual(declarations(sql).map(x=>x.relation),['public.a','private.b','billing_candidate.c']);
});
test('static API references retain dynamic gaps without treating Array.from as a database call',()=>{
 const r=clientReferences("supabase.from('profiles');supabase.from(table);Array.from(list);supabase.storage.from(BUCKET);api.rpc('safe_rpc')",'test.ts');
 assert.deepEqual(r.map(x=>[x.kind,x.name,x.dynamic]),[['relation','profiles',false],['relation',null,true],['storage',null,true],['rpc','safe_rpc',false]]);
});
test('field inventory is derived from the real allowlist including both profile corrections',()=>{
 const fields=exportFields();assert.equal(Object.values(fields).flat().length,233);
 assert.ok(fields.profile.includes('app_language'));assert.ok(fields.profile.includes('guide_completed_at'));
 for(const values of Object.values(fields))for(const name of ['access_token','refresh_token','password'])assert.ok(!values.includes(name));
});
