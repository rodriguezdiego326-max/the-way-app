import {test} from 'node:test';
import assert from 'node:assert/strict';
import {receipt,selectBuild} from './controller.mjs';
const source='6a2ed183f2f2bcfd999c7c529c3a45764afe0fcf';
const app='6a873baf8b77c8db0eea5054', team='6a873b6283f29eaf6ae84119';
const id='0'.repeat(24);
const current={id,app_id:app,workflow:{id:'solapath-customer-sandbox-sign-only'},
  branch:'codex/subscription-checkout-pause',commit:{hash:source}};
const signed={source,status:'CUSTOMER_SANDBOX_SIGNED',build:356,bundle:'com.rfgforge.solapath',
  ipaSha256:'a'.repeat(64),internalOnly:true,appleUploads:0,physicalQualified:false,audience:{
    status:'CUSTOMER_SANDBOX_INVENTORY',build:356,distribution:'HOLD',automaticGroups:1,
    automaticTesters:2,manualOwnerGroups:0,extra:'private'}};
function mock(prior,fail=false){
  const writes=[];
  const api=async (path,method,body)=>{
    if(method==='POST'){
      writes.push(body);
      if(fail)throw Error('uncertain_launch');
      return {data:{id}};
    }
    if(path==='/api/v3/apps/'+app)return {data:{id:app,team_id:team,archived:false}};
    assert.ok(path.startsWith('/api/v3/teams/'+team+'/builds?'));
    return {data:prior};
  };
  return {api,writes};
}
test('only reviewed manual signing job',async()=>{
  const {api,writes}=mock([]);
  assert.equal(await selectBuild(api,()=>source),id);
  assert.deepEqual(writes,[{branch:current.branch,workflow_id:current.workflow.id,inputs:{reviewed_commit:source},
    ssh_access_enabled:false,labels:['solapath-356-sign-only']}]);
});
test('existing run is adopted',async()=>{
  const {api,writes}=mock([current]);
  assert.equal(await selectBuild(api,()=>source),id);
  assert.equal(writes.length,0);
});
test('abort without launch on ambiguous inventory or changed branch',async()=>{
  for(const prior of [[current,current],[{...current,commit:null}],[]]){
    const {api,writes}=mock(prior);
    await assert.rejects(selectBuild(api,()=> 'changed'));
    assert.equal(writes.length,0);
  }
});
test('uncertain launch never retried',async()=>{
  const {api,writes}=mock([],true);
  await assert.rejects(selectBuild(api,()=>source),/uncertain_launch/);
  assert.equal(writes.length,1);
});
test('receipt requires unmodified scope and strips extra fields',()=>{
  assert.equal(receipt(signed).distribution,'HOLD');
  assert.ok(!JSON.stringify(receipt(signed)).includes('private'));
  for(const change of [{appleUploads:1},{source:'other'},{build:355},{internalOnly:false},{physicalQualified:true},
    {ipaSha256:''},{audience:{...signed.audience,distribution:'READY'}}])
    assert.throws(()=>receipt({...signed,...change}));
});
