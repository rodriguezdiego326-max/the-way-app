// Independent minimal Apple inventory read. No signing, provisioning,
// upload, group/tester changes or payment; only existing GET allowlist.
import {inspectInventory} from './apple-owner-preflight.mjs';
import {makeToken} from '../../../../scripts/staging-apple-api-auth.mjs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {branch} from './activation-contract.mjs';
const git=x=>execFileSync('git',['rev-parse',x],{encoding:'utf8'}).trim();
const requireOkay=(ok,reason)=>{if(!ok)throw Error(reason)};
async function main(env){
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 requireOkay(env.CM_BRANCH===branch&&env.CM_COMMIT===source&&env.CUSTOMER_REVIEWED_COMMIT===source&&env.CUSTOMER_REVIEWED_TREE===tree&&
  env.CM_BUILD_DIR===resolve('.')&&env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS&&
  env.CUSTOMER_READ_ONLY_ACTIVATION==='owner-staging-inventory-read-only-5min','unreviewed_read_only_context');
 const result=await inspectInventory(path=>fetch('https://api.appstoreconnect.apple.com'+path,{method:'GET',redirect:'error',credentials:'omit',
   signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+makeToken(env)}}));
 requireOkay(result.highest===355&&result.proposedBuild===364,'staging_inventory_requires_new_review');
 const receipt={...result,sourceCommit:source,sourceTree:tree,observedAt:new Date().toISOString()};
 mkdirSync('out/customer-device-inventory',{recursive:true,mode:0o700});
 writeFileSync('out/customer-device-inventory/redacted.json',JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify(receipt));
}
main(process.env).catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'apple_inventory_read_only_refused');process.exitCode=1});
