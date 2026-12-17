import {test} from 'node:test';
import assert from 'node:assert/strict';
import {receipt,selectBuild} from './controller.mjs';
const source='acc801b81e539023f9eb56055e220c9a43fd6ff4';
const app='6a873baf8b77c8db0eea5054', team='6a873b6283f29eaf6ae84119';
const id='0'.repeat(24);
const current={id,app_id:app,workflow:{id:'solapath-356-audience-match'},
  branch:'codex/customer-356-audience-match',commit:{hash:source}};
const signed={source,status:'OWNER_ROUTING_VERIFIED',build:356,automaticTesters:1,manualTesters:1,uploads:0,
  originalAccessPreserved:true,activeBuilds:12,extra:'private'};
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
test('only reviewed audience job',async()=>{
  const {api,writes}=mock([]);
  assert.equal(await selectBuild(api,()=>source),id);
  assert.deepEqual(writes,[{branch:current.branch,workflow_id:current.workflow.id,inputs:{reviewed_commit:source,operation:'preserve-current-builds-owner-future-only'},
    ssh_access_enabled:false,labels:['solapath-356-audience-match']}]);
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
  assert.equal(receipt(signed).status,'OWNER_ROUTING_VERIFIED');
  assert.ok(!JSON.stringify(receipt(signed)).includes('private'));
  for(const change of [{uploads:1},{source:'other'},{build:355},{automaticTesters:2},{manualTesters:0},
    {originalAccessPreserved:false},{activeBuilds:0}])
    assert.throws(()=>receipt({...signed,...change}));
});
