// Local file verification only. A match does not establish device delivery or Auth.
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExportFile} from './check-staging-export-file.mjs';
import {FIXTURE,matchFormerHouseholdExport} from '../tests/subscriptions/staging-export/former-household/hosted-model.mjs';
import {exact,requireThat,PROJECT,LABELS,SHA,hash,read} from '../tests/subscriptions/staging-export/hosted/model.mjs';
const identity=()=>Object.fromEntries(['src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','src/lib/dataExportPush.ts','src/lib/dataExportBilling.ts','src/lib/dataExportCommunity.ts','src/lib/dataExportFormerHousehold.ts'].map(p=>[p,hash(read(p))]));
export function formerHouseholdExpectation(packet,label){
 requireThat(LABELS.includes(label));return{schemaVersion:7,fixtureId:FIXTURE,projectRef:PROJECT,actorLabel:label,sourceCommit:packet.manifest.sourceCommit,
  sourceIdentity:identity(),provenance:'reviewed_synthetic_fixture_expected_values',expectedRows:packet.expected[label]};
}
export function verifyFormerHouseholdExportFile(raw,expected,{now=Date.now()}={}){
 try{
  requireThat(typeof raw==='string'&&Buffer.byteLength(raw)<=32*1024*1024&&Number.isFinite(now));
  requireThat(exact(expected,['schemaVersion','fixtureId','projectRef','actorLabel','sourceCommit','sourceIdentity','provenance','expectedRows'])&&
   expected.schemaVersion===7&&expected.fixtureId===FIXTURE&&expected.projectRef===PROJECT&&LABELS.includes(expected.actorLabel)&&SHA.test(expected.sourceCommit)&&
   expected.provenance==='reviewed_synthetic_fixture_expected_values'&&isDeepStrictEqual(expected.sourceIdentity,identity()));
  const value=JSON.parse(raw);requireThat(raw===JSON.stringify(value,null,2));const rows=matchFormerHouseholdExport(value,expected.expectedRows,now);
  return{schemaVersion:7,status:'SYNTHETIC_ARTIFACT_MATCH',actorLabel:expected.actorLabel,categories:69,rows,
   hostedQualification:'NOT_ESTABLISHED',deviceQualification:'NOT_ESTABLISHED',fullA17Pass:false};
 }catch{throw Error('staging_former_household_export_file_invalid');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{requireThat(process.argv.length===4);console.log(JSON.stringify(verifyFormerHouseholdExportFile(readExportFile(process.argv[2]),JSON.parse(readExportFile(process.argv[3])))));}
 catch{console.error('staging_former_household_export_file_blocked');process.exitCode=1;}
}
