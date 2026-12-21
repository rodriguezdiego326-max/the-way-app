import {readdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkBytes,origin} from './build-staging-ios.mjs';
import {customerDevicePrefix} from './build-customer-device-web.mjs';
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
  for(const [mail,id] of Object.entries(configuration.fixtures))if(!js.includes(mail)||!js.includes(id))throw Error('Missing bound fixture');
  for(const [id,members] of Object.entries(configuration.families))if(!js.includes(id)||members.some(member=>!js.includes(member)))throw Error('Missing bound household');
 }
 return {files,isolated:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 inspectCustomerWeb(process.argv[2],'sb_publishable_offline_fixture_only');
 console.log('Unsigned web candidate: isolated origins, fixture guard, unique auth namespace, native commerce, push, browser and realtime fences PASS');
}
