#!/usr/bin/env node
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validateReceipt} from './run-staging-a14-ci.mjs';
import {readStagingReceipt} from './read-staging-receipt.mjs';

export function validateRawA14Receipt(raw,runId,sha){
 try{
  if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>32768)throw new Error('invalid');
  const receipt=JSON.parse(raw);
  // Require the runner's serialized JSON. Duplicate or escaped duplicate keys,
  // extra data, alternate whitespace and BOMs must not disappear during parsing.
  if(raw!==JSON.stringify(receipt,null,2)+'\n')throw new Error('invalid');
  return validateReceipt(receipt,runId,sha);
 }catch{
  throw new Error('a14_receipt_invalid');
 }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const [path,runId,sha,...extra]=process.argv.slice(2);
  if(extra.length||!path)throw new Error('invalid');
  console.log(JSON.stringify(validateRawA14Receipt(readStagingReceipt(path,32768),runId,sha)));
 }catch{
  console.error('a14_receipt_blocked');
  process.exitCode=1;
 }
}
