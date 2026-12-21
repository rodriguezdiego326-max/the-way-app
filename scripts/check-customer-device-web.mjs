import {readdirSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkBytes,origin} from './build-staging-ios.mjs';
import {customerDevicePrefix} from './build-customer-device-web.mjs';
import {livePackageContract,OFFLINE_KEY} from '../tests/subscriptions/customer-device/live-package-contract.mjs';
export function inspectCustomerWeb(root,key,configuration=null){
 if(!root||typeof key!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(key))throw Error('Expected isolated build root and public key');
 const html=readFileSync(join(root,'index.html'),'utf8');
 if(!html.includes('Content-Security-Policy')||!html.includes("connect-src 'self' "+origin)||!/src="\.\/assets\/[\w.-]+\.js"/.test(html))throw Error('Missing isolated CSP or entry');
 let js='',files=0;
 function inspect(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){
  const p=join(dir,entry.name);
  if(entry.isDirectory())inspect(p);else if(entry.isFile()){
   const b=readFileSync(p);checkBytes(b,key);files++;
   if(entry.name.endsWith('.js'))js+=b.toString('utf8');
  }else throw Error('Unexpected bundle link');
 }}
 inspect(root);
 for(const expected of [origin,key,customerDevicePrefix,'customer_fixture_request_denied','customer-device-qualification-v1','CustomerDeviceDisabledStoreKit','customer_fixture_realtime_disabled','staging_push_disabled','staging_browser_disabled'])if(!js.includes(expected))throw Error('Missing isolated bundle control');
 if(/["']AppleSubscriptions["']/.test(js))throw Error('Unexpected native StoreKit bridge registration');
 if(configuration){
  // Check the complete serialized mapping, not independent UUID/email strings.
  const bytes=Buffer.from(JSON.stringify(configuration));
  const digest=createHash('sha256').update(bytes).digest('hex');
  livePackageContract(bytes,digest,key).verifyJavaScript(js);
 }
 return {files,isolated:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const args=process.argv.slice(2);
 if(args[0]==='--live'){
  if(args.length!==4)throw Error('Expected exact live root, config and digest');
  const bytes=readFileSync(args[2]);
  const contract=livePackageContract(bytes,args[3],process.env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY);
  inspectCustomerWeb(args[1],contract.key,JSON.parse(bytes.toString('utf8')));
 }else{
  if(args.length!==1||process.env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY)throw Error('Unexpected offline verifier configuration');
  inspectCustomerWeb(args[0],OFFLINE_KEY);
 }
 console.log('Unsigned web candidate: isolated origins, fixture guard, unique auth namespace, native commerce, push, browser and realtime fences PASS');
}
