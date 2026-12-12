#!/usr/bin/env node
import {readFileSync,statSync} from 'node:fs';
import {validateReceipt} from './run-staging-a14-ci.mjs';
try{
 const [path,runId,sha,...extra]=process.argv.slice(2);
 if(extra.length||!path||statSync(path).size>32768)throw new Error('invalid');
 const result=validateReceipt(JSON.parse(readFileSync(path,'utf8')),runId,sha);
 console.log(JSON.stringify(result));
}catch{
 console.error('a14_receipt_blocked');
 process.exitCode=1;
}
