// Read-only Apple inventory gate for the isolated customer-device candidate.
// Never uploads, assigns, signs, creates groups, or modifies an Apple record.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeToken} from '../../../../scripts/staging-apple-api-auth.mjs';
import {APP,BUNDLE,GROUP,checkAudience} from '../../../sermon-normal-app-delivery/owner.mjs';

const need=(ok,reason)=>{if(!ok)throw Error(reason)};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const number=x=>{need(typeof x==='string'&&/^[1-9][0-9]{0,8}$/.test(x),'invalid_build_number');return Number(x)};
const appPath='/v1/apps/'+APP;
const groupPath='/v1/betaGroups/'+GROUP;
export const inventoryPaths=Object.freeze({app:appPath,groups:appPath+'/betaGroups?limit=200',testers:groupPath+'/betaTesters?limit=200',builds:'/v1/builds?filter[app]='+APP+'&limit=200',assigned:groupPath+'/relationships/builds?limit=200'});
export function uploadLookup(build){
 need(Number.isSafeInteger(build)&&build>=365&&build<=999999999,'invalid_candidate_build');
 return appPath+'/buildUploads?'+new URLSearchParams({'filter[cfBundleVersion]':String(build),'filter[cfBundleShortVersionString]':'0.3.1','filter[platform]':'IOS','fields[buildUploads]':'cfBundleVersion,cfBundleShortVersionString,createdDate,uploadedDate,platform,state,build',include:'build',limit:'10'});
}
export function guardRead(method,path,build){
 need(method==='GET'&&(Object.values(inventoryPaths).includes(path)||(build!==undefined&&path===uploadLookup(build))),'unapproved_apple_request');
}
function rowsOf(rows,type){
 need(Array.isArray(rows)&&rows.every(r=>r?.type===type&&uuid(r.id)),'invalid_inventory_rows');
 const sorted=rows.map(x=>x.id).sort();
 need(new Set(sorted).size===sorted.length,'duplicate_inventory_rows');
 return sorted;
}
export function planBuilds(builds,assigned){
 const ids=rowsOf(builds,'builds'),assignedIds=rowsOf(assigned,'builds');
 need(ids.length>0&&assignedIds.length>0&&assignedIds.every(x=>ids.includes(x)),'invalid_owner_build_relationship');
 const records=builds.map(row=>({id:row.id,number:number(row.attributes?.version),state:row.attributes?.processingState,audience:row.attributes?.buildAudienceType})).sort((a,b)=>a.id.localeCompare(b.id));
 const high=Math.max(...records.map(r=>r.number)),highest=records.filter(r=>r.number===high);
 // Ambiguous or unfinished latest build blocks the single paid run.
 need(highest.length===1&&highest[0].state==='VALID'&&highest[0].audience==='INTERNAL_ONLY'&&assignedIds.includes(highest[0].id),'latest_staging_build_not_owner_ready');
 const build=Math.max(365,high+1);need(build<=999999999,'invalid_candidate_build');
 return {priorBuild:highest[0].id,highest:high,proposedBuild:build,records,assignedIds};
}
export function planInventory({app,groups,testers,builds,assigned}){
 return {audience:checkAudience(app,groups,testers),...planBuilds(builds,assigned)};
}
export async function inspectInventory(request){
 const read=async(path,build,one=false)=>{
  guardRead('GET',path,build);
  const res=await request(path);
  need(res?.ok===true&&!res.redirected,'apple_http_denied');
  const body=await res.text();need(Buffer.byteLength(body)<2*1024*1024,'oversized_apple_inventory');
  const result=JSON.parse(body);
  if(one){need(result.data&&typeof result.data==='object'&&!Array.isArray(result.data),'invalid_apple_record');return result.data;}
  need(Array.isArray(result.data)&&!result.links?.next,'incomplete_apple_inventory');return result.data;
 };
 const [app,groups,testers,builds,assigned]=await Promise.all([
  read(inventoryPaths.app,undefined,true),read(inventoryPaths.groups),read(inventoryPaths.testers),read(inventoryPaths.builds),read(inventoryPaths.assigned)
 ]);
 const p=planInventory({app,groups,testers,builds,assigned});
 const uploads=await read(uploadLookup(p.proposedBuild),p.proposedBuild);
 need(uploads.length===0,'candidate_upload_exists');
 // Digest binds the complete inventory, but the receipt omits private tester and build lists.
 return {status:'STAGING_OWNER_READ_ONLY_PREFLIGHT',app:APP,bundle:BUNDLE,group:GROUP,ownerCount:1,automaticDistribution:false,marketingVersion:'0.3.1',highest:p.highest,proposedBuild:p.proposedBuild,priorBuild:p.priorBuild,inventoryDigest:sha(JSON.stringify(p)),readOnly:true,upload:false,assignment:false};
}
export function verifySameInventory(before,after){
 need(before?.status==='STAGING_OWNER_READ_ONLY_PREFLIGHT'&&after?.status===before.status&&before.inventoryDigest===after.inventoryDigest&&before.proposedBuild===after.proposedBuild&&before.sourceCommit===after.sourceCommit,'apple_inventory_drift');
}
export const expectedPriorBuild='7623bc22-04d2-4198-b0df-eefe49178c98';
export function verifyReplacementInventory(receipt){
 need(receipt?.highest===364&&receipt.proposedBuild===365&&receipt.priorBuild===expectedPriorBuild,'staging_inventory_requires_new_review');
}
export function verifyApprovedInventory(receipt,approvedDigest){
 verifyReplacementInventory(receipt);
 need(/^[a-f0-9]{64}$/.test(approvedDigest??'')&&receipt.inventoryDigest===approvedDigest,'unreviewed_apple_inventory_or_build');
}
export async function main(args,env){
 need(args.length===2&&['preflight','recheck'].includes(args[0]),'wrong_mode');
 const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 need(env.CM_BRANCH==='codex/solapath-customer-device-startup-365-review'&&env.CM_COMMIT===source&&env.CUSTOMER_REVIEWED_COMMIT===source&&env.CM_BUILD_DIR===resolve('.')&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS,'wrong_codemagic_context');
 const receipt=await inspectInventory(path=>fetch('https://api.appstoreconnect.apple.com'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(25000),headers:{Authorization:'Bearer '+makeToken(env)}}));
 receipt.sourceCommit=source;
 // Strict selected plan and digest come from a separately reviewed, fresh live read.
 verifyApprovedInventory(receipt,env.CUSTOMER_APPLE_INVENTORY_DIGEST);
 // On recheck the existing reviewed receipt is immutable; no overwrite.
 if(args[0]==='recheck')verifySameInventory(JSON.parse(readFileSync(args[1],'utf8')),receipt);
 else writeFileSync(args[1],JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify(receipt));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main(process.argv.slice(2),process.env).catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'apple_owner_preflight_failed');process.exitCode=1});
