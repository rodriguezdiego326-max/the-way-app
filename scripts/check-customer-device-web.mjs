import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {checkBytes,origin} from './build-staging-ios.mjs';
import {customerDevicePrefix} from './build-customer-device-web.mjs';
import {livePackageContract,OFFLINE_KEY} from '../tests/subscriptions/customer-device/live-package-contract.mjs';
const args=process.argv.slice(2);
const live=args[0]==='--live';
const [root,configurationPath,digest]=live?args.slice(1):args;
if(!root||args.length!==(live?4:1))throw Error('Expected exact offline root or --live root configuration digest');
if(!live&&process.env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY)throw Error('Offline verifier refuses ambient live key');
const contract=live?livePackageContract(readFileSync(configurationPath),digest,process.env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY):null;
const key=contract?.key??OFFLINE_KEY;
const html=readFileSync(join(root,'index.html'),'utf8');
if(!html.includes('Content-Security-Policy')||!html.includes("connect-src 'self' "+origin)||!/src="\.\/assets\/[\w.-]+\.js"/.test(html))throw Error('Missing isolated CSP or entry');
let js='';
function inspect(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){
  const p=join(dir,entry.name);
  if(entry.isDirectory())inspect(p);else if(entry.isFile()){
    const b=readFileSync(p);checkBytes(b,key);
    if(entry.name.endsWith('.js'))js+=b.toString('utf8');
  }else throw Error('Unexpected bundle link');
}}
inspect(root);
for(const expected of [origin,key,customerDevicePrefix,'customer_fixture_request_denied','customer-device-qualification-v1','CustomerDeviceDisabledStoreKit','customer_fixture_realtime_disabled','staging_push_disabled','staging_browser_disabled'])if(!js.includes(expected))throw Error('Missing isolated bundle control');
if(/["']AppleSubscriptions["']/.test(js))throw Error('Unexpected native StoreKit bridge registration');
if(contract)console.log(JSON.stringify({scope:'live_configuration_shape_only',...contract.verifyJavaScript(js),signed:false,actualFixtureAuthVerified:false}));
console.log('Unsigned web candidate: isolated origins, fixture guard, unique auth namespace, native commerce, push, browser and realtime fences PASS');
