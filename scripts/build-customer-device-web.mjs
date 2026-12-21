// One explicitly selected Staging-only web candidate. No signed build or deploy.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {origin, stagingWebOptions} from './build-staging-ios.mjs';
import {customerFixtureFetchV2} from '../tests/subscriptions/customer-device/customer-network-v2.mjs';

export const customerDevicePrefix='solapath_staging_customer_device_auth_';
export function customerDeviceOptions(key, configuration, outDir='dist') {
  if (typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(key)) throw Error('Invalid public fixture key');
  // Validate the exact account/family allowlist before emitting any code.
  customerFixtureFetchV2(origin,()=>{},configuration);
  const options=stagingWebOptions(key,outDir,{signIn:false});
  options.mode='staging-customer-device';
  options.define['import.meta.env.VITE_SOLAPATH_ACCOUNT_EXPORT']=JSON.stringify('v3');
  const isolation=options.plugins[0], oldLoad=isolation.load, oldTransform=isolation.transform;
  isolation.load=function(id){
    if(id==='\0virtual:staging-ios-lock') return `globalThis.fetch=(${customerFixtureFetchV2.toString()})(${JSON.stringify(origin)},globalThis.fetch.bind(globalThis),${JSON.stringify(configuration)});\n`+
      `globalThis.WebSocket=class CustomerDeviceDeniedSocket { static CONNECTING=0; static OPEN=1; static CLOSING=2; static CLOSED=3; constructor(){throw Error('customer_fixture_realtime_disabled')} };`;
    return oldLoad.call(this,id);
  };
  isolation.transform=function(code,id){
    let next=oldTransform.call(this,code,id);
    if(typeof next!=='string')return next;
    if(id===resolve('src/lib/secureStorage.ts')) next=next.replace('solapath_staging_recovery_auth_',customerDevicePrefix);
    // Do not invoke the real native StoreKit bridge in this fixture package.
    // Native plist / signing restrictions must independently disable checkout.
    if(id.startsWith(resolve('src')+'/')) next=next.replace(/(['"])AppleSubscriptions\1/g,'"CustomerDeviceDisabledStoreKit"');
    return next;
  };
  return options;
}

async function main(){
  // Only a synthetic or explicitly supplied public key is allowed here. No
  // ambient VITE or Supabase variables, no service-role credential and no upload.
  if(process.env.CM_BUILD_ID || Object.keys(process.env).some(k=>/^(VITE_|SUPABASE_)/.test(k)))throw Error('Shared build environment denied');
  if(process.argv.length!==4)throw Error('Expected fixture JSON path and output directory');
  const config=JSON.parse(readFileSync(process.argv[2],'utf8'));
  const key=process.env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY||'sb_publishable_offline_fixture_only';
  const {build}=await import('vite');
  await build(customerDeviceOptions(key,config,process.argv[3]));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{console.error('Customer device web qualification failed');process.exitCode=1});
