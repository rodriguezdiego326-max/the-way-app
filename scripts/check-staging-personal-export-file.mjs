// Strict local file comparison. A match is not proof of hosted Auth or device delivery.
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExportFile} from './check-staging-export-file.mjs';
import {exact,requireThat,PROJECT,LABELS,SHA} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {FIXTURE_V3,personalSourceIdentity} from '../tests/subscriptions/staging-export/personal/hosted-model.mjs';
export function personalExpectation(packet,label){
 requireThat(LABELS.includes(label));return{schemaVersion:3,fixtureId:FIXTURE_V3,projectRef:PROJECT,actorLabel:label,sourceCommit:packet.manifest.sourceCommit,
  sourceIdentity:personalSourceIdentity(),provenance:'reviewed_synthetic_fixture_expected_values',expectedRows:packet.expected[label]};
}
export function matchPersonalExport(value,wanted,now=Date.now()){
 const names=Object.keys(wanted);requireThat(names.length===48&&exact(value,['exported_at','export_manifest',...names]),'expected_records_mismatch');
 const t=Date.parse(value.exported_at);requireThat(typeof value.exported_at==='string'&&Number.isFinite(t)&&new Date(t).toISOString()===value.exported_at&&t<=now+60000&&now-t<=86400000,'expected_records_mismatch');
 requireThat(isDeepStrictEqual(value.export_manifest,{schema_version:3,scope:'listed_account_records',snapshot:'sequential_reads',household_scope:'current_owner_or_adult_membership',personal_scope:'reviewed_personal_records_v1',table_counts:Object.fromEntries(Object.entries(wanted).map(([k,r])=>[k,r.length]))}),'expected_records_mismatch');
 for(const name of names)requireThat(Array.isArray(wanted[name])&&isDeepStrictEqual(value[name],wanted[name]),'expected_records_mismatch');
 return Object.values(wanted).reduce((n,rows)=>n+rows.length,0);
}
export function verifyPersonalExportFile(raw,expected,{now=Date.now()}={}){
 try{
  requireThat(typeof raw==='string'&&Buffer.byteLength(raw)<=32*1024*1024&&Number.isFinite(now));
  requireThat(exact(expected,['schemaVersion','fixtureId','projectRef','actorLabel','sourceCommit','sourceIdentity','provenance','expectedRows'])&&
   expected.schemaVersion===3&&expected.fixtureId===FIXTURE_V3&&expected.projectRef===PROJECT&&LABELS.includes(expected.actorLabel)&&SHA.test(expected.sourceCommit)&&
   expected.provenance==='reviewed_synthetic_fixture_expected_values'&&isDeepStrictEqual(expected.sourceIdentity,personalSourceIdentity()));
  const value=JSON.parse(raw);requireThat(raw===JSON.stringify(value,null,2));const rows=matchPersonalExport(value,expected.expectedRows,now);
  return{schemaVersion:3,status:'SYNTHETIC_ARTIFACT_MATCH',actorLabel:expected.actorLabel,categories:48,rows,hostedQualification:'NOT_ESTABLISHED',deviceQualification:'NOT_ESTABLISHED',fullA17Pass:false};
 }catch{throw Error('staging_personal_export_file_invalid');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{requireThat(process.argv.length===4);console.log(JSON.stringify(verifyPersonalExportFile(readExportFile(process.argv[2]),JSON.parse(readExportFile(process.argv[3])))));}
 catch{console.error('staging_personal_export_file_blocked');process.exitCode=1;}
}
