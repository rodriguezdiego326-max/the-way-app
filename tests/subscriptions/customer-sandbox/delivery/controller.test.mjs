import {test} from 'node:test';
import assert from 'node:assert/strict';
import {receipt,selectBuild} from './controller.mjs';
const source='505ce2d1bf85397f5e771bf7ae4830c11e78ad66';
const app='6a873baf8b77c8db0eea5054', team='6a873b6283f29eaf6ae84119';
const transfer='synthetic';
const id='0'.repeat(24);
const current={id,app_id:app,workflow:{id:'solapath-356-owner-upload'},
  branch:'codex/customer-356-owner-upload',commit:{hash:source}};
const signed={source,status:'OWNER_TESTFLIGHT_VERIFIED',build:356,automaticTesters:1,individualTesters:0,
  manualAssignments:0,attempts:1,physicalQualified:false,extra:'private',processing:'VALID',beta:'IN_BETA_TESTING',
  internalOnly:true,ipaSha256:'b7dce6b383a8737e39f4bcaae8fa88666f7de18cb0b899d4f5525d58db0eeed1'};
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
test('only reviewed delivery job',async()=>{
  const {api,writes}=mock([]);
  assert.equal(await selectBuild(api,()=>source,()=>transfer),id);
  assert.deepEqual(writes,[{branch:current.branch,workflow_id:current.workflow.id,inputs:{reviewed_commit:source},environment:{variables:{PRIVATE_356_DOWNLOAD:transfer}},
    ssh_access_enabled:false,labels:['solapath-356-owner-upload']}]);
});
test('existing run is adopted',async()=>{
  const {api,writes}=mock([current]);
  assert.equal(await selectBuild(api,()=>source,()=>transfer),id);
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
  await assert.rejects(selectBuild(api,()=>source,()=>transfer),/uncertain_launch/);
  assert.equal(writes.length,1);
});
test('receipt requires unmodified scope and strips extra fields',()=>{
  assert.equal(receipt(signed).status,'OWNER_TESTFLIGHT_VERIFIED');
  assert.ok(!JSON.stringify(receipt(signed)).includes('private'));
  for(const change of [{attempts:2},{source:'other'},{build:355},{automaticTesters:2},{manualAssignments:1},
    {individualTesters:1},{physicalQualified:true},{internalOnly:false},{ipaSha256:'other'},{processing:'PROCESSING'}])
    assert.throws(()=>receipt({...signed,...change}));
});

test('no launch with a missing artifact',async()=>{
  const {api,writes}=mock([]);
  await assert.rejects(selectBuild(api,()=>source,()=>null));
  assert.equal(writes.length,0);
});
