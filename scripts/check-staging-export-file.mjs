// Local comparison only. A matching file does not prove hosted Auth/RLS/device behavior.
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {exportFields,sha256,ROOT,STAGING_REF} from './privacy-data-inventory.mjs';

const MAX_BYTES=32*1024*1024;
const fail=()=>{throw Error('staging_export_file_invalid');};
const keys=(value,expected)=>value&&typeof value==='object'&&!Array.isArray(value)&&isDeepStrictEqual(Object.keys(value).sort(),[...expected].sort());
export function readExportFile(path){
 let fd;
 try{
  const before=lstatSync(path);if(!before.isFile()||before.size<1||before.size>MAX_BYTES)fail();
  fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const opened=fstatSync(fd);if(!opened.isFile()||opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)fail();
  const bytes=Buffer.alloc(opened.size+1);let used=0;
  while(used<bytes.length){const n=readSync(fd,bytes,used,bytes.length-used,null);if(!n)break;used+=n;}
  const after=fstatSync(fd);if(used!==opened.size||after.size!==opened.size||after.mtimeMs!==opened.mtimeMs||after.ctimeMs!==opened.ctimeMs)fail();
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,used));
 }catch{fail();}finally{if(fd!==undefined)closeSync(fd);}
}
export function verifyExportFile(raw,expected,{now=Date.now()}={}){
 try{
  if(typeof raw!=='string'||Buffer.byteLength(raw)>MAX_BYTES||!Number.isFinite(now))fail();
  if(!keys(expected,['schemaVersion','fixtureId','projectRef','actorLabel','collectorSha256','sanitizerSha256','provenance','expectedRows'])||
   expected.schemaVersion!==1||expected.fixtureId!=='a17-listed-records-v1'||expected.projectRef!==STAGING_REF||
   !['A','B'].includes(expected.actorLabel)||expected.provenance!=='logical_synthetic_fixture_not_hosted_seed')fail();
  if(expected.collectorSha256!==sha256(readFileSync(ROOT+'/src/lib/dataExport.ts'))||
   expected.sanitizerSha256!==sha256(readFileSync(ROOT+'/src/lib/dataExportSanitizer.ts')))fail();
  const fields=exportFields(),names=Object.keys(fields),value=JSON.parse(raw);
  // This is exactly deliverDataExport's serialization. Reject duplicate/escaped
  // duplicate keys, BOMs and overflow normalization rather than losing evidence.
  if(raw!==JSON.stringify(value,null,2)||!keys(value,['exported_at','export_manifest',...names])||!keys(expected.expectedRows,names))fail();
  const time=Date.parse(value.exported_at);
  if(typeof value.exported_at!=='string'||!Number.isFinite(time)||new Date(time).toISOString()!==value.exported_at||time>now+60000||now-time>86400000)fail();
  const manifest=value.export_manifest;
  if(!keys(manifest,['schema_version','scope','snapshot','table_counts'])||manifest.schema_version!==1||manifest.scope!=='listed_account_records'||manifest.snapshot!=='sequential_reads'||!keys(manifest.table_counts,names))fail();
  let total=0;
  for(const name of names){
   const rows=value[name],wanted=expected.expectedRows[name];
   if(!Array.isArray(rows)||!Array.isArray(wanted)||!Number.isSafeInteger(manifest.table_counts[name])||manifest.table_counts[name]!==rows.length||!isDeepStrictEqual(rows,wanted))fail();
   if(rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!fields[name].includes(k))))fail();
   total+=rows.length;
  }
  if(total>50000||value.profile.length!==1)fail();
  return {schemaVersion:1,status:'SYNTHETIC_ARTIFACT_MATCH',fixtureId:expected.fixtureId,actorLabel:expected.actorLabel,
   categories:names.length,rows:total,hostedQualification:'NOT_ESTABLISHED',deviceQualification:'NOT_ESTABLISHED',fullA17Pass:false};
 }catch{fail();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv.length!==4)fail();
  const expectationText=readExportFile(process.argv[3]);
  const expectation=JSON.parse(expectationText);
  if(expectationText!==JSON.stringify(expectation,null,2)+'\n')fail();
  console.log(JSON.stringify(verifyExportFile(readExportFile(process.argv[2]),expectation)));
 }catch{console.error('staging_export_file_blocked');process.exitCode=1;}
}
