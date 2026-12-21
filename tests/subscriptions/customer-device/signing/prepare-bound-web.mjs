// Only after the exact live disposable fixture manifest has been independently
// reviewed; no signing, upload, provider or account mutation in this step.
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {verifyBinding,verifyPublicKey,digest} from './fixture-binding.mjs';
import {inspectCustomerWeb} from '../../../../scripts/check-customer-device-web.mjs';
import {customerDeviceOptions} from '../../../../scripts/build-customer-device-web.mjs';
const need=(ok,msg)=>{if(!ok)throw Error(msg)};
async function main(){
 const env=process.env;
 const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 need(process.argv.length===4&&env.CM_BRANCH==='codex/solapath-staging-customer-device-sign-20261221'&&env.CM_COMMIT===source&&env.CUSTOMER_REVIEWED_COMMIT===source&&env.CM_BUILD_DIR===resolve('.')&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS,'wrong_codemagic_context');
 need(!Object.keys(env).some(k=>/^(VITE_|SUPABASE_)/.test(k)),'shared_environment_denied');
 const binding=JSON.parse(readFileSync(process.argv[2],'utf8')),key=env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY;
 need(digest(binding)===env.CUSTOMER_FIXTURE_BINDING_SHA256,'reviewed_fixture_manifest_mismatch');
 const {configuration}=verifyBinding(binding,key,{source});
 await verifyPublicKey(key,fetch);
 const output=resolve(process.argv[3]);need(output===resolve('dist'),'unexpected_output_directory');
 const {build}=await import('vite');
 await build(customerDeviceOptions(key,configuration,output));
 const r=inspectCustomerWeb(output,key,configuration);
 console.log(JSON.stringify({status:'BOUND_CUSTOMER_WEB_REVIEW',source,files:r.files,configurationSha256:binding.configurationSha256,isolated:true,upload:false,physicalQualified:false}));
}
main().catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'bound_customer_web_failed');process.exitCode=1});
