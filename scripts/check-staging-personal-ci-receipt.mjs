import {readExportFile} from './check-staging-export-file.mjs';
import {checkCiReceiptText} from './run-staging-personal-ci.mjs';
try{
  if(process.argv.length!==3)throw Error('invalid');
  const result=checkCiReceiptText(readExportFile(process.argv[2]));
  console.log(JSON.stringify(result));if(result.status!=='client_checks_passed')process.exitCode=1;
}catch{console.error('a17_personal_ci_receipt_blocked');process.exitCode=1;}
