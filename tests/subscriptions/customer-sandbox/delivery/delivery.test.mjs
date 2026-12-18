import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkSigned,submitOnce} from './upload.mjs';
import {verifyOwnerOnly,verifyApple} from './apple.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const stageGroup='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
const identity=x=>x===id(90)?'5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad':'';
const owner='owner@example.invalid';
const tester=(n,email)=>({type:'betaTesters',id:id(n),attributes:{email}});
const group=(key,name,auto)=>({type:'betaGroups',id:key,attributes:{name,isInternalGroup:true,hasAccessToAllBuilds:auto}});
const build=(n,version)=>({type:'builds',id:id(n),attributes:{version,processingState:'VALID',
  uploadedDate:new Date().toISOString(),expired:false,expirationDate:'2100-01-01T00:00:00Z',buildAudienceType:'INTERNAL_ONLY'}});
function client(opts={}){
  const old=build(12,'283'),candidate=build(13,'361'),prior=build(14,'356'),last=build(15,'357'),latest=build(16,'358'),previous=build(17,'359'),installed=build(18,'360');
  if(opts.installedPublic)installed.attributes.buildAudienceType='APP_STORE_ELIGIBLE';
  if(opts.previousPublic)previous.attributes.buildAudienceType='APP_STORE_ELIGIBLE';
  if(opts.latestPublic)latest.attributes.buildAudienceType='APP_STORE_ELIGIBLE';
  if(opts.lastPublic)last.attributes.buildAudienceType='APP_STORE_ELIGIBLE';
  if(opts.priorPublic)prior.attributes.buildAudienceType='APP_STORE_ELIGIBLE';
  if(opts.publicBuild)candidate.attributes.buildAudienceType='APP_STORE_ELIGIBLE';
  const current=opts.uploaded?[candidate]:[];
  const a={type:'apps',id:'6803636196',attributes:{bundleId:'com.rfgforge.solapath'}};
  return async(method,path)=>{
    assert.equal(method,'GET');
    if(path==='/v1/apps/6803636196'||path.endsWith('/app'))return {data:a};
    if(path.startsWith('/v1/apps/6845691284/'))return {data:[group(stageGroup,'SOLAPATH Staging - Owner',false)]};
    if(path.includes('/betaGroups?'))return {data:[group(id(1),'Internal',true),
      group(id(2),'SOLAPATH Internal - Manual',false),...(opts.auto?[group(id(3),'extra',true)]:[])]};
    if(path.includes(stageGroup+'/betaTesters?'))return {data:[tester(90,owner)]};
    if(path.includes(id(1)+'/betaTesters?'))return {data:[tester(80,opts.wrong?'another@example.invalid':owner),
      ...(opts.extra?[tester(81,'other@example.invalid')]:[])]};
    if(path.includes(id(2)+'/betaTesters?'))return {data:[tester(81,'other@example.invalid')]};
    if(path.includes('filter[expired]'))return {data:[old,...(opts.noPrior?[]:[prior]),...(opts.noLast?[]:[last]),...(opts.noLatest?[]:[latest]),...(opts.noPrevious?[]:[previous]),...(opts.noInstalled?[]:[installed]),...current]};
    if(path.includes('filter[version]'))return {data:current};
    if(path.includes('buildUploads?'))return {data:opts.opaque?[{type:'buildUploads',id:'opaque-token-361'}]:opts.pending?[{type:'buildUploads',id:id(91)}]:[]};
    if(path.includes(id(1)+'/builds?'))return {data:[old,prior,last,latest,previous,installed,...(opts.unassigned?[]:current)]};
    if(path.includes(id(2)+'/builds?'))return {data:[...(opts.installedManual?[installed]:[]),...(opts.previousManual?[previous]:[]),...(opts.latestManual?[latest]:[]),...(opts.lastManual?[last]:[]),...(opts.priorManual?[prior]:[]),...(opts.missing?[]:[old]),...(opts.manual?current:[])]};
    if(path.endsWith('/preReleaseVersion'))return {data:{attributes:{version:'0.3.1',platform:'IOS'}}};
    if(path.includes(id(18)+'/individualTesters?'))return {data:opts.installedTester?[tester(3,'other@example.invalid')]:[]};
    if(path.includes(id(17)+'/individualTesters?'))return {data:opts.previousTester?[tester(3,'other@example.invalid')]:[]};
    if(path.includes(id(16)+'/individualTesters?'))return {data:opts.latestTester?[tester(3,'other@example.invalid')]:[]};
    if(path.includes(id(15)+'/individualTesters?'))return {data:opts.lastTester?[tester(3,'other@example.invalid')]:[]};
    if(path.includes(id(14)+'/individualTesters?'))return {data:opts.priorTester?[tester(3,'other@example.invalid')]:[]};
    if(path.includes('/individualTesters?'))return {data:opts.individual?[tester(3,'other@example.invalid')]:[]};
    if(path.endsWith('/buildBetaDetail'))return {data:{attributes:{internalBuildState:'IN_BETA_TESTING'}}};
    throw Error('unapproved_route');
  };
}
const before=()=>verifyOwnerOnly(client(),identity);
const after=async(opts={})=>verifyApple(client({uploaded:true,...opts}),await before(),Date.now(),identity);
test('only the internal automatic owner sees the processed candidate',async()=>{
  assert.equal(await after(),'OWNER_AVAILABLE');
  assert.equal(await after({unassigned:true}),'WAITING_FOR_TESTFLIGHT');
});
for(const key of ['auto','wrong','extra','pending','uploaded','missing','priorManual','priorPublic','noPrior','priorTester','lastManual','lastPublic','noLast','lastTester','latestPublic','latestManual','latestTester','noLatest','noPrevious','previousPublic','previousTester','previousManual','installedManual','installedTester','installedPublic','noInstalled']){
  test(key+' prevents any submission',async()=>{
    let calls=0;
    await assert.rejects(submitOnce(()=>verifyOwnerOnly(client({[key]:true}),identity),()=>calls++,()=>{},()=>{}));
    assert.equal(calls,0);
  });
}
for(const key of ['publicBuild','individual','manual','wrong','extra','missing','priorManual','priorPublic','noPrior','priorTester','lastManual','lastPublic','noLast','lastTester','latestPublic','latestManual','latestTester','noLatest','noPrevious','previousPublic','previousTester','previousManual','installedManual','installedTester','installedPublic','noInstalled'])
  test('post-upload rejects '+key,async()=>assert.rejects(after({[key]:true})));
for(const broken of [true,false])test('single submission with uncertain transport '+broken,async()=>{
  let calls=0,reads=0;
  await submitOnce(before,()=>{calls++;if(broken)throw Error('timeout');},async()=>{reads++;},()=>{});
  assert.equal(calls,1);
  assert.equal(reads,1);
});
test('only the matching locally signed archive is eligible',()=>{
  const source='a'.repeat(40),digest='e'.repeat(64);
  const row={source,build:361,status:'CUSTOMER_SANDBOX_SIGNED',bundle:'com.rfgforge.solapath',
    appleUploads:0,internalOnly:true,physicalQualified:false,ipaSha256:digest,
    audience:{build:361,distribution:'HOLD',automaticGroups:1,automaticTesters:1,status:'CUSTOMER_SANDBOX_INVENTORY'}};
  checkSigned(row,source,digest);
  for(const change of [{source:'other'},{build:356},{appleUploads:1},{internalOnly:false},{physicalQualified:true},
    {ipaSha256:'other'},{bundle:'com.rfgforge.solapath.staging'},{audience:{...row.audience,automaticTesters:2}}]){
    assert.throws(()=>checkSigned({...row,...change},source,digest));
  }
});

test('opaque upload identifiers never permit a duplicate launch and can be counted after acceptance',async()=>{
  await assert.rejects(verifyOwnerOnly(client({opaque:true}),identity),/build_in_use/);
  assert.equal(await after({opaque:true}),'OWNER_AVAILABLE');
  const read=client({uploaded:true});
  for(const data of [[{type:'buildUploads',id:''}],[{type:'buildUploads',id:'one'},{type:'buildUploads',id:'two'}]]){
    const call=(method,path)=>path.includes('buildUploads?')?{data}:read(method,path);
    await assert.rejects(verifyApple(call,await before(),Date.now(),identity));
  }
});

test('an upload without a build is visible but never available or retried',async()=>{
  const preflight=await before();
  const started=Date.now();
  assert.equal(await verifyApple(client(),preflight,started,identity),'NOT_LISTED');
  for(const opts of [{pending:true},{opaque:true}]){
    const read=client(opts);
    let writes=0;
    await submitOnce(async()=>preflight,()=>{writes++;},async()=>{
      assert.equal(await verifyApple(read,preflight,started,identity),'UPLOAD_VISIBLE');
      assert.equal(await verifyApple(read,preflight,started,identity),'UPLOAD_VISIBLE');
      assert.equal(await verifyApple(client({...opts,uploaded:true}),preflight,started,identity),'OWNER_AVAILABLE');
    },()=>{});
    assert.equal(writes,1);
    await assert.rejects(verifyOwnerOnly(read,identity),/build_in_use/);
  }
});

test('ambiguous upload inventory stops before declaring availability',async()=>{
  const beforeUpload=await before();
  const read=client();
  const call=(method,path)=>path.includes('buildUploads?')
    ?{data:['one','two'].map(id=>({type:'buildUploads',id}))}:read(method,path);
  await assert.rejects(verifyApple(call,beforeUpload,Date.now(),identity),/duplicate_upload/);
});
