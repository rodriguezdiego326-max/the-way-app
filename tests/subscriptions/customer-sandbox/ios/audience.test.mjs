import test from 'node:test';
import assert from 'node:assert/strict';
import {inventory} from './audience.mjs';

const prefix='/v1/apps/6803636196';
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
function mock({app='com.rfgforge.solapath', automatic=true, number=false, upload=false, next=false}={}) {
  return async path => {
    if (path === prefix) return {data:{type:'apps', id:'6803636196', attributes:{bundleId:app}}};
    if (path.startsWith('/v1/builds?filter[app]=6803636196&filter[version]=358&')) return {data:number?[{}]:[]};
    if (path.startsWith(prefix+'/buildUploads?')) return {data:upload?[{}]:[]};
    if (path===prefix+'/betaGroups?limit=200') return {data:[1,2].map(n=>({
      type:'betaGroups', id:id(n), attributes:{isInternalGroup:true, hasAccessToAllBuilds:automatic}}))};
    if (path.startsWith('/v1/betaGroups/') && path.endsWith('/betaTesters?limit=200')) return {
      data:[3,4].map(n=>({type:'betaTesters', id:id(n), attributes:{email:'private'}})),links:{next}};
    throw Error('unexpected_path');
  };
}
test('multiple automatic groups count distinct testers and redact identities',async()=>{
  assert.deepEqual(await inventory(mock()),{status:'CUSTOMER_SANDBOX_INVENTORY',build:358,
    automaticGroups:2, automaticTesters:2, manualOwnerGroups:0, distribution:'HOLD'});
});
test('manual groups do not authorize a distribution',async()=>{
  const result=await inventory(mock({automatic:false}));
  assert.equal(result.manualOwnerGroups,0);
  assert.equal(result.distribution,'HOLD');
});
for(const [key,value,code] of [
  ['app','com.rfgforge.solapath.staging','wrong_apple_app'],
  ['number',true,'build_number_in_use'],['upload',true,'build_number_in_use'],
  ['next',true,'incomplete_inventory'],['automatic',null,'unknown_distribution'],
]) test('reject '+key,async()=>assert.rejects(inventory(mock({[key]:value})),new RegExp(code)));
