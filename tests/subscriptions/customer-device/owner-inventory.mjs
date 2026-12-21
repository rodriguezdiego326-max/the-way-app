// Read only. Never calls upload, group assignment, user or tester mutations.
// A reviewed single-run signing controller must invoke this with the official
// Apple integration and compare a fresh inventory again before any upload.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {APP,GROUP,BUNDLE,checkAudience} from '../../sermon-normal-app-delivery/owner.mjs';
import {makeToken} from '../../../scripts/staging-apple-api-auth.mjs';
const proposed=364, previous=355;
const app='/v1/apps/'+APP, group='/v1/betaGroups/'+GROUP;
const paths=Object.freeze({app,groups:app+'/betaGroups?limit=200',testers:group+'/betaTesters?limit=200',
  builds:'/v1/builds?filter[app]='+APP+'&limit=200',assigned:group+'/relationships/builds?limit=200',
  uploads:app+'/buildUploads?'+new URLSearchParams({'filter[cfBundleVersion]':String(proposed),'filter[cfBundleShortVersionString]':'0.3.1','filter[platform]':'IOS',limit:'10'})});
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const ids=rows=>{
 check(Array.isArray(rows)&&rows.every(x=>x?.type==='builds'&&uuid(x.id)),'invalid_builds');
 const list=rows.map(x=>x.id).sort();check(new Set(list).size===list.length,'duplicate_builds');return list;
};

export function checkBuilds(builds,assigned,uploads){
 const all=ids(builds),selected=ids(assigned);
 check(selected.every(id=>all.includes(id)),'unexpected_assigned_build');
 check(Array.isArray(uploads)&&uploads.length===0,'build_upload_already_exists');
 check(builds.every(x=>/^[1-9][0-9]*$/.test(x.attributes?.version)&&Number.isSafeInteger(Number(x.attributes.version))),'invalid_build_number');
 check(builds.every(x=>Number(x.attributes.version)<proposed),'build_plan_not_fresh');
 // Staging and the regular app are separate Apple records. A regular 363
 // does not make Staging 363 the predecessor. Stop if reviewed history drifted.
 check(Math.max(...builds.map(x=>Number(x.attributes.version)))===previous,'previous_build_changed');
 const prior=builds.filter(x=>x.attributes.version===String(previous));
 check(prior.length===1&&prior[0].attributes.processingState==='VALID'&&
   prior[0].attributes.buildAudienceType==='INTERNAL_ONLY'&&selected.includes(prior[0].id),'previous_build_not_owner_only');
 return {buildNumber:proposed,previousBuildNumber:previous,previousBuildId:prior[0].id,builds:all,assigned:selected,uploads:0};
}

export function guardRequest(method,path,body){
 check(method==='GET'&&body===undefined&&Object.values(paths).includes(path),'unapproved_apple_request');
}
function client(){
 return async(path)=>{
  guardRequest('GET',path);
  const response=await fetch('https://api.appstoreconnect.apple.com'+path,{method:'GET',redirect:'error',credentials:'omit',
    headers:{authorization:'Bearer '+makeToken(process.env)},signal:AbortSignal.timeout(20000)});
  check(response.ok,'apple_inventory_http_'+response.status);
  const text=await response.text();
  check(Buffer.byteLength(text)<2*1024*1024,'apple_inventory_too_large');
  return JSON.parse(text);
 };
}
export async function readInventory(read,verifyAudience=checkAudience){
 const result=Object.fromEntries(await Promise.all(Object.entries(paths).map(async([key,path])=>{
  const response=await read(path);
  check(response&&typeof response==='object'&&!response.links?.next,'incomplete_inventory');
  check(key==='app'?(response.data&&typeof response.data==='object'&&!Array.isArray(response.data)):Array.isArray(response.data),'unexpected_inventory_shape');
  return [key,response.data];
 })));
 return {...checkBuilds(result.builds,result.assigned,result.uploads),audience:verifyAudience(result.app,result.groups,result.testers)};
}
const signedBranch='codex/solapath-staging-customer-device-sign-20261221';
async function run(){
 // The proposed branch does not yet exist. This deliberately refuses other
 // release branches, shared environments, reruns or ad-hoc terminal invocation.
 const e=process.env,commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 check(e.CM_BRANCH===signedBranch&&e.CM_COMMIT===commit&&e.CUSTOMER_DEVICE_REVIEWED_COMMIT===commit&&
       e.CM_BUILD_DIR===resolve('.')&&!e.CM_TAG&&!e.CM_PULL_REQUEST_NUMBER&&!e.GITHUB_ACTIONS,'wrong_codemagic_context');
 const [mode,receiptPath]=process.argv.slice(2);
 check(['preflight','compare'].includes(mode)&&receiptPath&&resolve(receiptPath).startsWith(resolve('out/customer-device')+'/'),'wrong_mode');
 const inventory=await readInventory(client());
 const result={status:'CUSTOMER_DEVICE_OWNER_PREFLIGHT',sourceCommit:commit,bundleId:BUNDLE,...inventory};
 if(mode==='preflight')writeFileSync(receiptPath,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 else check(JSON.stringify(JSON.parse(readFileSync(receiptPath,'utf8')))===JSON.stringify(result),'owner_inventory_changed');
 console.log(JSON.stringify({status:result.status,buildNumber:proposed,ownerOnly:true,unchanged:mode==='compare',uploaded:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)run().catch(()=>{
 console.error('Owner-only Staging inventory refused');process.exitCode=1;
});
