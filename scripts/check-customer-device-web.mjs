import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {checkBytes,origin} from './build-staging-ios.mjs';
import {customerDevicePrefix} from './build-customer-device-web.mjs';
const root=process.argv[2], key='sb_publishable_offline_fixture_only';
if(!root)throw Error('Expected offline build root');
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
console.log('Unsigned web candidate: isolated origins, fixture guard, unique auth namespace, native commerce, push, browser and realtime fences PASS');
