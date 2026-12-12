import {readExportFile} from './check-staging-export-file.mjs';
import {canonicalJson} from './prepare-staging-export-hosted.mjs';
import {validateReceipt} from './run-staging-export-hosted.mjs';
try{
  if(process.argv.length!==3)throw Error('invalid');
  const result=validateReceipt(canonicalJson(readExportFile(process.argv[2])));
  console.log(JSON.stringify(result));if(result.status!=='client_checks_passed')process.exitCode=1;
}catch{console.error('a17_hosted_receipt_blocked');process.exitCode=1;}
