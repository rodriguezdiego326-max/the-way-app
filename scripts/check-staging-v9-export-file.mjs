// Local file verification only. A match does not establish device delivery or Auth.
import {isDeepStrictEqual} from 'node:util';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readExportFile} from './check-staging-export-file.mjs';
import {matchCombinedExport} from '../tests/subscriptions/email-history/combined-runner.mjs';
import {exact,requireThat,PROJECT,LABELS,hash,read} from '../tests/subscriptions/staging-export/hosted/model.mjs';
const FIXTURE='a17-v9-clean-device';
const CANDIDATE='cc5a9a4ee6e8e775beef617dfad2f9b1110223be';
const identity=()=>Object.fromEntries(['src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','src/lib/dataExportPush.ts','src/lib/dataExportBilling.ts','src/lib/dataExportCommunity.ts','src/lib/dataExportFormerHousehold.ts','src/lib/dataExportPreferences.ts','src/lib/dataExportEmailHistory.ts','src/lib/dataExportCleanup.ts','src/lib/transcriptionCleanupQueue.ts'].map(p=>[p,hash(read(p))]));
export function v9Expectation(packet,label){
 requireThat(LABELS.includes(label));return{schemaVersion:9,fixtureId:FIXTURE,projectRef:PROJECT,actorLabel:label,sourceCommit:packet.manifest.sourceCommit,
  sourceIdentity:identity(),provenance:'reviewed_synthetic_fixture_expected_values',expectedRows:packet.expected[label]};
}
export function verifyV9ExportFile(raw,expected,{now=Date.now()}={}){
 try{
  requireThat(typeof raw==='string'&&Buffer.byteLength(raw)<=32*1024*1024&&Number.isFinite(now));
  requireThat(exact(expected,['schemaVersion','fixtureId','projectRef','actorLabel','sourceCommit','sourceIdentity','provenance','expectedRows'])&&
   expected.schemaVersion===9&&expected.fixtureId===FIXTURE&&expected.projectRef===PROJECT&&LABELS.includes(expected.actorLabel)&&expected.sourceCommit===CANDIDATE&&
   expected.provenance==='reviewed_synthetic_fixture_expected_values'&&isDeepStrictEqual(expected.sourceIdentity,identity()));
  const value=JSON.parse(raw);requireThat(raw===JSON.stringify(value,null,2));
  // The isolated export target cannot create transcription jobs. Unexpected local data fails closed.
  requireThat(isDeepStrictEqual(value.local_device_data,{schema_version:1,scope:'this_device_only',pending_completed_transcription_cleanup:[]}));
  delete value.local_device_data;
  const rows=matchCombinedExport(value,expected.expectedRows,expected.actorLabel,now);
  return{schemaVersion:9,status:'SYNTHETIC_ARTIFACT_MATCH',actorLabel:expected.actorLabel,categories:72,rows,
   hostedQualification:'NOT_ESTABLISHED',deviceQualification:'NOT_ESTABLISHED',fullA17Pass:false};
 }catch{throw Error('staging_v9_export_file_invalid');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{requireThat(process.argv.length===4);console.log(JSON.stringify(verifyV9ExportFile(readExportFile(process.argv[2]),JSON.parse(readExportFile(process.argv[3])))));}
 catch{console.error('staging_v9_export_file_blocked');process.exitCode=1;}
}
