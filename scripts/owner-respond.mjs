// Run from the verified delivery checkout. Read only a public challenge on stdin.
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {authorize} from './owner-package.mjs';
import {responseName} from './owner-envelope.mjs';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const [commit,receiptFile,keyFile]=process.argv.slice(2);
const receipt=JSON.parse(readFileSync(receiptFile));
const branch='codex/staging-'+receipt.buildNumber+'-transfer';
const path='tests/subscriptions/encrypted-artifacts/Build'+receipt.buildNumber+'.ipa.enc';
if(git('branch','--show-current')!==branch||git('rev-parse','HEAD')!==commit||
 git('status','--porcelain')!==''||git('ls-remote','--exit-code','origin','refs/heads/'+branch).split(/\s/)[0]!==commit||
 (statSync(keyFile).mode&0o077)!==0)throw Error('unverified_owner_checkout');
const c=JSON.parse(readFileSync(0,'utf8'));
const key=Buffer.from(readFileSync(keyFile,'utf8').trim(),'base64');
try{
 const response=authorize(c,commit,receipt,readFileSync(path),key);
 writeFileSync(responseName(c),response+'\n',{flag:'wx'});
 console.log(responseName(c));
}finally{key.fill(0)}
