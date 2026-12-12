import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readStagingReceipt} from './read-staging-receipt.mjs';
import {validateRawA14Receipt} from './check-staging-a14-receipt.mjs';
import {consistentReceipt} from './check-staging-expiry-receipt.mjs';

const ROOT=dirname(dirname(fileURLToPath(import.meta.url)));
const CANARY='OFFLINE_RECEIPT_PRIVATE_SENTINEL';
const a14Raw=readFileSync(join(ROOT,'tests/subscriptions/evidence/STAGING-A14-RUN-48916192693/receipt.json'),'utf8');
const expiryRaw=readFileSync(join(ROOT,'tests/subscriptions/evidence/A03-EXPIRY-RUN15-48897827768.json'),'utf8');
const a14=JSON.parse(a14Raw),expiry=JSON.parse(expiryRaw);
const formatted=r=>JSON.stringify(r,null,2)+'\n';
// Synthetic positive input for offline validator coverage only. Never persisted
// as provider evidence or used to replace the original blocked Run 15 receipt.
const syntheticExpiry=structuredClone(expiry);
syntheticExpiry.status='passed';syntheticExpiry.genuineExpiredBearerQualified=true;
syntheticExpiry.cases[3].pass=true;syntheticExpiry.cases[3].reason='edge_jwt_expired';
delete syntheticExpiry.code;
const configurations=[
 {label:'A-14',script:'check-staging-a14-receipt.mjs',raw:a14Raw,run:a14.runId,sha:a14.sourceCommit,max:32768},
 {label:'expiry',script:'check-staging-expiry-receipt.mjs',raw:formatted(syntheticExpiry),run:expiry.runId,sha:expiry.sourceCommit,max:16384},
];
function temporary(action){
 const root=mkdtempSync(join(tmpdir(),'solapath-receipt-files-'));
 try{return action(root);}finally{rmSync(root,{recursive:true,force:true});}
}
function cli(c,path,extra=[]){
 return spawnSync(process.execPath,[join(ROOT,'scripts',c.script),path,c.run,c.sha,...extra],{
  cwd:ROOT,encoding:'utf8',timeout:5000,
  env:{PATH:process.env.PATH,NODE_OPTIONS:process.env.NODE_OPTIONS??'',TZ:'UTC'},
 });
}
function blocked(result){
 assert.equal(result.error,undefined,'validator timed out or failed to start');
 assert.equal(result.signal,null);
 assert.equal(result.status,1);
 assert.match(result.stdout+result.stderr,/^(?:a14_receipt_blocked|receipt_blocked)\n$/);
 assert.ok(!(result.stdout+result.stderr).includes(CANARY));
}

test('original A-14 receipt remains valid without qualifying inventory or cleanup',()=>{
 assert.deepEqual(validateRawA14Receipt(a14Raw,a14.runId,a14.sourceCommit),{
  clientBoundaryChecksPassed:true,fullA14Qualified:false,independentInventoryRequired:true,cleanupVerified:false,
 });
});
test('original genuine Run 15 remains blocked after verifier hardening',()=>temporary(root=>{
 assert.equal(consistentReceipt(expiryRaw,expiry.runId,expiry.sourceCommit),false);
 const path=join(root,'receipt.json');writeFileSync(path,expiryRaw);blocked(cli(configurations[1],path));
}));
for(const [label,mutate] of [
 ['duplicate top-level key',raw=>raw.replace('{\n','{\n  "sourceCommit": "'+CANARY+'",\n')],
 ['identical duplicate key',raw=>raw.replace('{\n','{\n  "runId": "'+a14.runId+'",\n')],
 ['escaped duplicate key',raw=>raw.replace('{\n','{\n  "\\u0072unId": "'+CANARY+'",\n')],
 ['nested overwritten failure',raw=>raw.replace('"pass": true,','"pass": false,\n      "pass": true,')],
 ['escaped key alias',raw=>raw.replace('"runId"','"\\u0072unId"')],
 ['alternate whitespace',raw=>JSON.stringify(JSON.parse(raw))+'\n'],
 ['trailing JSON',raw=>raw+'{"private":"'+CANARY+'"}'],
 ['extra newline',raw=>raw+'\n'],
 ['byte-order mark',raw=>'\ufeff'+raw],
 ['malformed private input',()=>'{"private":"'+CANARY],
 ]){
 test('raw A-14 receipt rejects '+label+' with fixed diagnostics',()=>{
  assert.throws(()=>validateRawA14Receipt(mutate(a14Raw),a14.runId,a14.sourceCommit),{message:'a14_receipt_invalid'});
 });
}
for(const [label,mutate] of [
 ['case reordering',r=>r.cases.reverse()],
 ['date-only timestamp',r=>{r.checkedAtUtc='2026-12-12';}],
 ['numeric timestamp',r=>{r.checkedAtUtc=0;}],
 ['noncanonical offset',r=>{r.checkedAtUtc='2026-12-12T01:58:34.496+00:00';}],
 ['invalid calendar timestamp',r=>{r.checkedAtUtc='2026-02-30T00:00:00.000Z';}],
 ['retired project',r=>{r.projectRef='ovtkhdsvbkvqjbkujrqw';}],
 ['production project',r=>{r.projectRef='tmdozaxdvammarxsxjai';}],
 ['private payload',r=>{r.private=CANARY;}],
 ]){
 test('A-14 receipt rejects '+label,()=>{
  const changed=structuredClone(a14);mutate(changed);
  assert.throws(()=>validateRawA14Receipt(formatted(changed),a14.runId,a14.sourceCommit),{message:'a14_receipt_invalid'});
 });
}
test('A-14 requires positive string run ID and a string source SHA',()=>{
 for(const run of ['0','0001',1,null]){
  const changed={...a14,runId:run};
  assert.throws(()=>validateRawA14Receipt(formatted(changed),run,a14.sourceCommit));
 }
 assert.throws(()=>validateRawA14Receipt(a14Raw,a14.runId,null));
});

for(const c of configurations){
 test(c.label+' CLI accepts its canonical offline control with exactly three arguments',()=>temporary(root=>{
  const path=join(root,'receipt.json');writeFileSync(path,c.raw);
  const result=cli(c,path);assert.equal(result.status,0);assert.equal(result.stderr,'');
  assert.equal(readFileSync(path,'utf8'),c.raw);
 }));
 for(const [label,contents] of [
  ['empty file',''],['oversized bytes','x'.repeat(c.max+1)],
  ['multibyte size overflow','é'.repeat(Math.floor(c.max/2)+1)],
  ['invalid UTF-8',Buffer.concat([Buffer.from([0xff]),Buffer.from(c.raw)])],
  ['private malformed input','{"private":"'+CANARY],
  ['duplicate raw fields',c.raw.replace('{\n','{\n  "runId": "'+CANARY+'",\n')],
 ]){
  test(c.label+' CLI rejects '+label+' without echoing input',()=>temporary(root=>{
   const path=join(root,CANARY+'.json');writeFileSync(path,contents);blocked(cli(c,path));
  }));
 }
 test(c.label+' CLI rejects extra arguments',()=>temporary(root=>{
  const path=join(root,'receipt.json');writeFileSync(path,c.raw);blocked(cli(c,path,[CANARY]));
 }));
 test(c.label+' CLI rejects a directory and missing file',()=>temporary(root=>{
  const directory=join(root,CANARY);mkdirSync(directory);blocked(cli(c,directory));blocked(cli(c,join(root,CANARY+'.missing')));
 }));
 test(c.label+' CLI rejects symbolic links without changing their target',()=>temporary(root=>{
  const target=join(root,'actual.json'),link=join(root,CANARY+'.json');
  writeFileSync(target,c.raw);symlinkSync(target,link);blocked(cli(c,link));
  assert.equal(readFileSync(target,'utf8'),c.raw);
 }));
 test(c.label+' CLI rejects a FIFO without waiting for a writer',{skip:process.platform==='win32'},()=>temporary(root=>{
  const path=join(root,CANARY);execFileSync('mkfifo',[path]);blocked(cli(c,path));
 }));
}
test('bounded reader accepts the exact byte limit and rejects invalid limits',()=>temporary(root=>{
 const path=join(root,'input');writeFileSync(path,'é'.repeat(8));
 assert.equal(readStagingReceipt(path,16),'é'.repeat(8));
 for(const max of [15,0,-1,1.5,65537,NaN,'16'])assert.throws(()=>readStagingReceipt(path,max),{message:'receipt_file_invalid'});
}));
test('receipt checker modules import without executing CLI behavior',()=>{
 const result=spawnSync(process.execPath,['--input-type=module','-e',
  "await import('./scripts/check-staging-a14-receipt.mjs');await import('./scripts/check-staging-expiry-receipt.mjs');"],
 {cwd:ROOT,encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH,NODE_OPTIONS:process.env.NODE_OPTIONS??''}});
 assert.equal(result.status,0);assert.equal(result.stdout,'');assert.equal(result.stderr,'');
});
