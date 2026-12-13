// Offline web candidate only. No key probe, native signing, upload or workflow.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {checkBytes} from './build-staging-ios.mjs';
export const origin='https://axlfbhiedcrefyffmfvs.supabase.co';
export const policy="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src "+origin+"; form-action 'none'; base-uri 'none'; object-src 'none'";
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function validateConfig(c){
 assert.deepEqual(Object.keys(c).sort(),['actorIds','publishableKey','sourceCommit']);
 assert.match(c.publishableKey,/^sb_publishable_[A-Za-z0-9_-]{12,300}$/);assert.match(c.sourceCommit,/^[0-9a-f]{40}$/);
 assert.deepEqual(Object.keys(c.actorIds).sort(),['A','B','C']);assert.equal(new Set(Object.values(c.actorIds)).size,3);
 for(const id of Object.values(c.actorIds))assert.match(id,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
}
export async function buildDeviceWeb(config,outDir){
 validateConfig(config);assert.ok(outDir,'Explicit new output directory required');
 const out=resolve(outDir);assert.equal(existsSync(out),false,'Do not overwrite an existing build');
 const root=resolve('src/stagingExport'),src=resolve('src'),virtual='virtual:staging-export-config';
 const {build}=await import('vite');const {default:react}=await import('@vitejs/plugin-react');
 const disabled=new Set(['@/screens/AccountDeletionScreen','@/components/DeleteAllMemoriesDialog','@/components/AIProcessingConsentDialog']);
 const sources=new Set(['scripts/build-staging-export-device.mjs','scripts/build-staging-ios.mjs','package.json','package-lock.json','src/stagingExport/index.html']);
 await build({configFile:false,root,base:'./',publicDir:false,envDir:false,envPrefix:'SOLAPATH_UNUSED_',mode:'staging-export',
  resolve:{alias:{'@':src}},plugins:[{
   name:'isolated-export-device',enforce:'pre',resolveId(id){
    if(id===virtual)return '\0'+virtual;
    if(id===src+'/lib/supabase'||id===src+'/lib/supabase.ts'||id==='@/lib/supabase')return root+'/client.ts';
    const normalized=id.startsWith(src+'/')?'@/'+id.slice(src.length+1).replace(/\.tsx?$/,''):id;
    if(disabled.has(normalized))return '\0export-disabled-component';
    if(normalized==='@/lib/aiConsent')return '\0export-disabled-consent';
    if(normalized==='@/lib/privacyConfig')return '\0export-disabled-link';
   },load(id){
    if(id==='\0'+virtual)return 'export default '+JSON.stringify(config)+';';
    if(id==='\0export-disabled-component')return 'export default function Disabled(){throw Error("staging_export_disabled")}';
    if(id==='\0export-disabled-consent')return 'const disabled=()=>{throw Error("staging_export_disabled")};export const grantAiConsent=disabled,withdrawAiConsent=disabled,hasCurrentAiConsent=()=>false;';
    if(id==='\0export-disabled-link')return 'export const openPrivacyPolicy=()=>{throw Error("staging_export_disabled")};';
   },transform(_code,id){if(id.startsWith(src+'/')&&!id.includes('?'))sources.add(id.slice(resolve('.').length+1));},
   transformIndexHtml:{order:'post',handler:html=>html.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="'+policy+'">').replace(/ crossorigin(?:="")?(?=[\s>])/gi,'')},
  },react()],build:{outDir:out,emptyOutDir:false,sourcemap:false}});
 const files=[];const walk=(dir,prefix='')=>{for(const e of readdirSync(dir,{withFileTypes:true})){const name=prefix+e.name;
  if(e.isDirectory())walk(join(dir,e.name),name+'/');else{assert.ok(e.isFile());files.push(name);}}};walk(out);files.sort();
 const html=readFileSync(join(out,'index.html'),'utf8');assert.ok(html.includes(policy));assert.ok(!/crossorigin|https?:\/\//.test(html.replace(policy,'')));
 for(const file of files)checkBytes(readFileSync(join(out,file)),config.publishableKey);
 const js=files.filter(f=>f.endsWith('.js')).map(f=>readFileSync(join(out,f),'utf8')).join('\n');
 for(const required of [origin,'pending_completed_transcription_cleanup','export_my_communication_email_history_v1','export_my_communication_preferences_v1','requester_existing_communication_preferences_v1','export_my_former_household_invitations_v1','requester_own_invitation_actions_outside_current_household_v1','export_my_community_records_v1','requester_and_current_household_history_v1','export_my_billing_records_v1','requester_billing_history_v1','export_my_push_records_v1','staging_export_request_denied','REFRESH_DISABLED','solapath_export_memory_only','Test accounts only.','Solo cuentas de prueba.'])assert.ok(js.includes(required),required);
 assert.ok(!js.includes('solapath_auth_'));assert.ok(!js.includes('/functions/v1/delete-account'));
 const manifest={schemaVersion:1,status:'OFFLINE_WEB_CANDIDATE_NOT_SIGNED',sourceCommitClaim:config.sourceCommit,sourceCommitVerified:false,
  projectRef:'axlfbhiedcrefyffmfvs',intendedBundleId:'com.rfgforge.solapath.staging',exportVersion:9,categories:72,allowedFields:528,
  keyAcceptanceVerified:false,hostedSchemaApplied:false,liveQualification:'NOT_RUN',nativePackageVerified:false,
  inputs:[...sources].sort().map(path=>({path,sha256:digest(readFileSync(path))})),
  files:files.map(path=>({path,sha256:digest(readFileSync(join(out,path)))}))};
 writeFileSync(join(out,'candidate-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});return manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,input,out]=process.argv.slice(2);
 try{assert.equal(mode,'--build-offline');const result=await buildDeviceWeb(JSON.parse(readFileSync(input,'utf8')),out);console.log(JSON.stringify({status:result.status,files:result.files.length,liveQualification:result.liveQualification}));}
 catch{console.error('Staging export candidate build failed. No signing or upload permitted.');process.exitCode=1;}
}
