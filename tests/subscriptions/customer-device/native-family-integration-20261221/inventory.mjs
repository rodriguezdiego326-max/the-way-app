// New manual five-minute read-only gate. No signing, upload or assignment.
import {inspectInventory} from '../signing/apple-owner-preflight.mjs';
import {makeToken} from '../../../../scripts/staging-apple-api-auth.mjs';
import {inspectSku,combineInventory} from './inventory-contract.mjs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const git=x=>execFileSync('git',['rev-parse',x],{encoding:'utf8'}).trim();
const need=(x,e)=>{if(!x)throw Error(e);};
async function main(env){
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 need(env.CM_BRANCH==='codex/solapath-native-family-qualification-20261221'&&env.CM_COMMIT===source&&env.NATIVE_REVIEWED_COMMIT===source&&env.NATIVE_REVIEWED_TREE===tree&&env.CM_BUILD_DIR===resolve('.')&&env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS&&env.NATIVE_INVENTORY_ACTIVATION==='owner-native-family-inventory-read-only-5min','wrong_read_only_context');
 // Pure GET implementation; inherited owner preflight validates each exact owner endpoint.
 const get=async path=>{
  need(typeof path==='string'&&path.startsWith('/v1/')&&!path.includes('://')&&!path.includes('#')&&!path.includes('..'),'unsafe_read_path');
  const res=await fetch('https://api.appstoreconnect.apple.com'+path,{method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+makeToken(env)}});
  need(res.ok&&!res.redirected,'apple_read_failed');return res;
 };
 const owner=await inspectInventory(get);
 console.log(JSON.stringify({kind:'staging_owner_inventory_observed',ownerCount:owner.ownerCount,automaticDistribution:owner.automaticDistribution,
  highest:owner.highest,proposedBuild:owner.proposedBuild,readOnly:true,upload:false,assignment:false}));
 const sku=await inspectSku(async path=>{const res=await get(path);const raw=await res.text();need(Buffer.byteLength(raw)<2*1024*1024,'oversized_inventory');const json=JSON.parse(raw);need(Array.isArray(json.data)&&!json.links?.next,'incomplete_inventory');return json.data;},e=>console.log(JSON.stringify(e)));
 const result={...combineInventory(owner,sku),sourceCommit:source,sourceTree:tree,observedAt:new Date().toISOString()};
 mkdirSync('out/native-family-inventory',{recursive:true,mode:0o700});
 writeFileSync('out/native-family-inventory/redacted.json',JSON.stringify(result)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify(result));
}
main(process.env).catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'inventory_refused');process.exitCode=1});
