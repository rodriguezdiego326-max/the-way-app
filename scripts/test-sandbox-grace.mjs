import {test} from 'node:test';
import assert from 'node:assert/strict';
import {grace} from './sandbox-grace.mjs';
const id='6803636196',type='subscriptionGracePeriods';
const expected={type,id,attributes:{sandboxOptIn:true}};
const app={type:'apps',id,attributes:{name:'SOLAPATH',bundleId:'com.rfgforge.solapath',
  subscriptionStatusUrlForSandbox:'https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-sandbox-lifecycle',
  subscriptionStatusUrlVersionForSandbox:'V2'}};
for(const scenario of ['activate','already','production','wrong_app','wrong_id','missing','race','readback','lost_response','no_apply','settings_changed','denied']){
 test(scenario,async()=>{
  let writes=0,reads=0;
  const api=async(method,path,body)=>{
    if(method==='PATCH'){
      writes++;assert.equal(path,'/v1/subscriptionGracePeriods/'+id);assert.deepEqual(body,{data:expected});
      if(scenario==='lost_response')throw Error('uncertain');
      if(scenario==='denied')throw Error('apple_patch_http_403');
      return;
    }
    assert.equal(method,'GET');
    if(path==='/v1/apps/'+id)return {data:scenario==='wrong_app'?{...app,id:'other'}:app};
    assert.equal(path,'/v1/apps/'+id+'/subscriptionGracePeriod');reads++;
    return {data:{type,id:scenario==='wrong_id'?'other':id,attributes:{
      optIn:scenario==='production'||(reads===2&&scenario==='race')||(writes>0&&scenario==='readback'),
      sandboxOptIn:scenario==='missing'?undefined:scenario==='already'||(writes===1&&!['no_apply','denied'].includes(scenario)),
      renewalType:'ALL_RENEWALS',duration:scenario==='settings_changed'&&writes?'THREE_DAYS':'SIXTEEN_DAYS'}}};
  };
  if(['activate','already','lost_response'].includes(scenario)){
    const verified=await grace(api,async()=>{});assert.equal(verified.production,false);assert.equal(verified.sandbox,true);
    assert.equal(verified.changed,scenario!=='already');
  }else await assert.rejects(grace(api,async()=>{}),/^(Error: )?(production_not_off|app_mismatch|unexpected_grace|not_confirmed|metadata_changed|apple_patch_http_403)$/);
  assert.equal(writes,['already','production','wrong_app','wrong_id','missing','race'].includes(scenario)?0:1);
 });
}
