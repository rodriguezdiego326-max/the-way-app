import {test} from 'node:test';
import assert from 'node:assert/strict';
import {receipt,selectBuild} from './controller.mjs';
const source='136ccb7579a732cab77e0d17426757354d256348';
const app='6a873baf8b77c8db0eea5054', team='6a873b6283f29eaf6ae84119';
const id='0'.repeat(24);
const current={id,app_id:app,workflow:{id:'solapath-361-owner-recovery'},
  branch:'codex/customer-361-owner-recovery',commit:{hash:source}};
const signed={source,status:'OWNER_TESTFLIGHT_VERIFIED',build:361,automaticTesters:1,individualTesters:0,
  manualAssignments:0,attempts:1,physicalQualified:false,extra:'private',processing:'VALID',beta:'IN_BETA_TESTING',
  internalOnly:true,ipaSha256:'b7dce6b383a8737e39f4bcaae8fa88666f7de18cb0b899d4f5525d58db0eeed1'};
const archive={status:'CUSTOMER_SANDBOX_SIGNED',build:361,source,bundle:'com.rfgforge.solapath',
  internalOnly:true,physicalQualified:false,appleUploads:0,ipaSha256:signed.ipaSha256};
const failedRun={id:'6b24915531fc09bae70f12dd',app_id:app,status:'failed',branch:'codex/customer-361-owner-upload',
  commit:{hash:'819db70abc69caf6b0e3a4159e92488773294cd6'},workflow:{id:'solapath-361-owner-upload'}};
function mock(prior,fail=false,previous=failedRun){
  const writes=[];
  const api=async (path,method,body)=>{
    if(method==='POST'){
      writes.push(body);
      if(fail)throw Error('uncertain_launch');
      return {data:{id}};
    }
    if(path==='/api/v3/builds/'+failedRun.id)return {data:previous};
    if(path==='/api/v3/apps/'+app)return {data:{id:app,team_id:team,archived:false}};
    assert.ok(path.startsWith('/api/v3/teams/'+team+'/builds?'));
    return {data:prior};
  };
  return {api,writes};
}
test('only reviewed delivery job',async()=>{
  const {api,writes}=mock([]);
  assert.equal(await selectBuild(api,()=>source),id);
  assert.deepEqual(writes,[{branch:current.branch,workflow_id:current.workflow.id,inputs:{reviewed_commit:source},
    ssh_access_enabled:false,labels:['solapath-361-owner-recovery']}]);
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
  assert.equal(receipt(signed,archive).status,'OWNER_TESTFLIGHT_VERIFIED');
  assert.ok(!JSON.stringify(receipt(signed,archive)).includes('private'));
  for(const change of [{attempts:2},{source:'other'},{build:355},{automaticTesters:2},{manualAssignments:1},
    {individualTesters:1},{physicalQualified:true},{internalOnly:false},{ipaSha256:'other'},{processing:'PROCESSING'}])
    assert.throws(()=>receipt({...signed,...change},archive));
});

test('missing, changed and stale signing records fail closed',()=>{
  assert.throws(()=>receipt(signed));
  for(const change of [{source:'another'}, {build:356}, {internalOnly:false}, {appleUploads:1},
    {ipaSha256:'a'.repeat(64)},{bundle:'com.rfgforge.solapath.staging'}]){
    assert.throws(()=>receipt(signed,{...archive,...change}));
  }
});

test('a replacement requires the exact previous job to have failed',async()=>{
  for(const patch of [{status:'finished'},{status:'building'},{id:'other'},{app_id:'other'},
    {branch:'other'},{commit:null},{workflow:current.workflow}]){
    const {api,writes}=mock([],false,{...failedRun,...patch});
    await assert.rejects(selectBuild(api,()=>source),/prior_run_unconfirmed/);
    assert.equal(writes.length,0);
  }
});
