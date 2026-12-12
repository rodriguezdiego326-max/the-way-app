import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,truncateSync,readFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {verifyExportFile,readExportFile} from './check-staging-export-file.mjs';
import {buildSyntheticFixture} from '../tests/subscriptions/staging-export/synthetic-fixture.mjs';
import {fixture,loadExporter} from '../tests/subscriptions/data-export-fixture.mjs';
import {prepareExportPacket} from './prepare-staging-export.mjs';
const observedAt='2026-12-12T04:00:00.000Z',now=Date.parse(observedAt);
const encode=x=>JSON.stringify(x,null,2);
function sample(label='A'){
 const {expected}=buildSyntheticFixture(label),rows=structuredClone(expected.expectedRows);
 const value={exported_at:observedAt,...rows,export_manifest:{schema_version:1,scope:'listed_account_records',snapshot:'sequential_reads',table_counts:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length]))}};
 return {expected,value};
}
function reject(value,expected){assert.throws(()=>verifyExportFile(encode(value),expected,{now}),{message:'staging_export_file_invalid'});}
for(const actor of ['A','B'])test('actual collector matches independent '+actor+' fixture including pagination and sanitized profile fields',async()=>{
 const {rows,expected,actor:id}=buildSyntheticFixture(actor),{state}=fixture();state.rows=rows;state.actor=id;state.pageCap=37;
 const {exportUserData}=await loadExporter(),value=await exportUserData(id);
 const r=verifyExportFile(encode(value),expected);
 assert.equal(r.status,'SYNTHETIC_ARTIFACT_MATCH');assert.equal(r.categories,20);assert.equal(r.rows,actor==='A'?1024:20);
 assert.equal(r.fullA17Pass,false);assert.equal(r.hostedQualification,'NOT_ESTABLISHED');
 assert.ok(!JSON.stringify(r).includes('A17_PRIVATE_SYNTHETIC_CANARY'));
});
for(const category of Object.keys(sample().value).filter(k=>!['exported_at','export_manifest'].includes(k)))test('missing '+category+' cannot pass file comparison',()=>{
 const {value,expected}=sample();delete value[category];reject(value,expected);
});
for(const [name,change] of [
 ['truncated page',v=>v.memories.pop()],['forged manifest count',v=>v.export_manifest.table_counts.memories--],
 ['duplicate row',v=>{v.memories[1]=v.memories[0];}],['another account record',v=>{v.prayers[0].title='A17_B_prayers_0';}],
 ['unknown top-level field',v=>{v.access_token='A17_PRIVATE_SYNTHETIC_CANARY';}],
 ['nested credential',v=>{v.memories[0].access_token='A17_PRIVATE_SYNTHETIC_CANARY';}],
 ['unlisted manifest category',v=>{v.export_manifest.table_counts.other_users=0;}],
 ['incorrect scope',v=>{v.export_manifest.scope='all_account_records';}],
 ['claimed transactional snapshot',v=>{v.export_manifest.snapshot='transactional';}],
 ['stale download',v=>{v.exported_at='2026-12-10T00:00:00.000Z';}],
 ['future timestamp',v=>{v.exported_at='2026-12-13T00:00:00.000Z';}],
])test(name+' remains blocked',()=>{const {value,expected}=sample();change(value);reject(value,expected);});
test('changed source, wrong project and unexpected expectation metadata are rejected',()=>{
 const {value,expected}=sample();
 for(const patch of [{projectRef:'tmdozaxdvammarxsxjai'},{collectorSha256:'0'.repeat(64)},{sanitizerSha256:'0'.repeat(64)},{unexpected:true},{actorLabel:'unknown'}])reject(value,{...expected,...patch});
});
test('malformed, duplicate-key, BOM and noncanonical JSON do not hide conflicting evidence',()=>{
 const {value,expected}=sample(),raw=encode(value);
 for(const text of ['{',raw+'\n','\ufeff'+raw,raw.replace('"profile":','"profile":[],"profile":'),raw.replace('"profile":','"\\u0070rofile":[],"profile":'),JSON.stringify(value)]){
  assert.throws(()=>verifyExportFile(text,expected,{now}),{message:'staging_export_file_invalid'});
 }
});
test('reader rejects directories symlinks empty oversized and invalid UTF-8 files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'a17-file-'));
 try{
  const valid=join(dir,'valid');writeFileSync(valid,'{}');assert.equal(readExportFile(valid),'{}');
  const empty=join(dir,'empty');writeFileSync(empty,'');
  const link=join(dir,'link');symlinkSync(valid,link);
  const huge=join(dir,'huge');writeFileSync(huge,'');truncateSync(huge,32*1024*1024+1);
  const bad=join(dir,'invalid-utf8');writeFileSync(bad,Buffer.from([0xc3,0x28]));
  for(const path of [dir,empty,link,huge,bad,join(dir,'missing')])assert.throws(()=>readExportFile(path),{message:'staging_export_file_invalid'});
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('CLI emits only fixed failure text, never file content or paths',()=>{
 const dir=mkdtempSync(join(tmpdir(),'a17-cli-'));
 try{
  const file=join(dir,'private.json');writeFileSync(file,'A17_PRIVATE_SYNTHETIC_CANARY');
  // Isolate application diagnostics from the host's injected experimental proxy warning.
  const r=spawnSync(process.execPath,['--no-warnings','scripts/check-staging-export-file.mjs',file,file],{encoding:'utf8'});
  assert.equal(r.status,1);assert.equal(r.stdout,'');assert.equal(r.stderr.trim(),'staging_export_file_blocked');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('offline packet is reproducible, private on disk and cannot start or claim a live run',()=>{
 const dir=mkdtempSync(join(tmpdir(),'a17-packet-'));
 try{
  assert.deepEqual(prepareExportPacket(dir),{status:'PREPARED_OFFLINE_NOT_RUN',files:3,liveExecutable:false,fullA17Pass:false});
  const plan=JSON.parse(readFileSync(join(dir,'a17-review-packet.json')));
  assert.equal(plan.hostedSeedCreated,false);assert.equal(plan.automaticWorkflow,false);
  assert.equal(plan.schemaObservation.status,'INSTALLED_AND_METADATA_VERIFIED');
  assert.equal(plan.schemaObservation.currentAuthorization,false);
  assert.equal(plan.hostedFixturePreparation.status,'PREPARED_OFFLINE_NOT_APPLIED');
  assert.ok(plan.blockers.includes('actual_fixture_configuration_and_seed_required'));
  assert.ok(plan.blockers.includes('genuine_ABC_sessions_required'));
  assert.ok(!plan.blockers.includes('sixteen_export_tables_absent_in_observed_V2'));
  assert.deepEqual(plan.records.map(x=>x.rows),[1024,20]);assert.equal(plan.requiredActors.length,3);
  for(const label of ['A','B']){
   const file=join(dir,'a17-'+label+'.expected.json');
   assert.deepEqual(JSON.parse(readFileSync(file)),buildSyntheticFixture(label).expected);
   assert.equal(statSync(file).mode&0o777,0o600);
  }
  assert.throws(()=>prepareExportPacket(dir),{message:'staging_export_packet_invalid'});
  assert.throws(()=>prepareExportPacket(process.cwd()),{message:'staging_export_packet_invalid'});
  assert.throws(()=>prepareExportPacket('relative'),{message:'staging_export_packet_invalid'});
 }finally{rmSync(dir,{recursive:true,force:true});}
});
