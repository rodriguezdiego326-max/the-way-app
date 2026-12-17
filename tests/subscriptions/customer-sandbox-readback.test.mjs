import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyOwnerOnly,verifyApple,auditExisting357,auditExisting358} from './customer-sandbox/readback/apple.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const stageGroup='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
const identity=x=>x===id(90)?'5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad':'';
const owner='owner@example.invalid';
const tester=(n,email)=>({type:'betaTesters',id:id(n),attributes:{email}});
const group=(key,name,auto)=>({type:'betaGroups',id:key,attributes:{name,isInternalGroup:true,hasAccessToAllBuilds:auto}});
const build=(n,version)=>({type:'builds',id:id(n),attributes:{version,processingState:'VALID',
  uploadedDate:'2026-12-17T20:43:00Z',expired:false,expirationDate:'2100-01-01T00:00:00Z',buildAudienceType:'INTERNAL_ONLY'}});
function client(opts={}){
  const old=build(12,'283'),candidate=build(13,opts.next?'358':'357'),prior=build(14,'356');
  const last=opts.next && !opts.missing357?[build(15,'357')]:[];
  if(opts.next){
    candidate.attributes.uploadedDate='2026-12-17T21:18:00Z';
    candidate.attributes.processingState=opts.processing??'VALID';
    if(opts.oldUpload)candidate.attributes.uploadedDate='2026-12-17T20:43:00Z';
  }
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
    if(opts.next && path.includes('filter[version]'))assert.match(path,/filter\[version\]=358&/);
    if(opts.next && path.includes('buildUploads?')){
      assert.equal(new URL(path,'https://example.invalid').searchParams.get('filter[cfBundleVersion]'),'358');
      return {data:(opts.uploads??[]).map(id=>({id,type:'buildUploads'}))};
    }
    if(path.includes('filter[expired]'))return {data:[old,...last,...(opts.noPrior?[]:[prior]),...current]};
    if(path.includes('filter[version]'))return {data:current};
    if(path.includes('buildUploads?'))return {data:opts.pending?[{type:'buildUploads',id:id(91)}]:[]};
    if(path.includes(id(1)+'/builds?'))return {data:[old,prior,...last,...(opts.unassigned?[]:current)]};
    if(path.includes(id(2)+'/builds?'))return {data:[...(opts.manual357?last:[]),...(opts.priorManual?[prior]:[]),...(opts.missing?[]:[old]),...(opts.manual?current:[])]};
    if(path.endsWith('/preReleaseVersion'))return {data:{attributes:{version:'0.3.1',platform:'IOS'}}};
    if(path.includes(id(15)+'/individualTesters?'))return {data:opts.extra357?[tester(3,'other@example.invalid')]:[]};
    if(path.includes(id(14)+'/individualTesters?'))return {data:opts.priorTester?[tester(3,'other@example.invalid')]:[]};
    if(path.includes('/individualTesters?'))return {data:opts.individual?[tester(3,'other@example.invalid')]:[]};
    if(path.endsWith('/buildBetaDetail'))return {data:{attributes:{internalBuildState:'IN_BETA_TESTING'}}};
    throw Error('unapproved_route');
  };
}
const before=()=>verifyOwnerOnly(client(),identity);
const after=async(opts={})=>verifyApple(client({uploaded:true,...opts}),await before(),Date.parse('2026-12-17T20:35:03Z'),identity);
// Use a fixed clock so checks are deterministic outside the TestFlight period.
test.before(()=>{test.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-17T21:45:00Z')});});
test.after(()=>test.mock.timers.reset());
test('only the internal automatic owner sees the processed candidate',async()=>{
  assert.equal(await after(),'OWNER_AVAILABLE');
  assert.equal(await after({unassigned:true}),'WAITING_FOR_TESTFLIGHT');
});
for(const key of ['auto','wrong','extra','pending','uploaded','missing','priorManual','priorPublic','noPrior','priorTester']){
  test('preflight rejects '+key,async()=>{
    await assert.rejects(verifyOwnerOnly(client({[key]:true}),identity));
  });
}
for(const key of ['publicBuild','individual','manual','wrong','extra','missing','priorManual','priorPublic','noPrior','priorTester'])
  test('post-upload rejects '+key,async()=>assert.rejects(after({[key]:true})));

test('current group verification cannot stand in for a missing or changed preflight',async()=>{
  const now=Date.parse('2026-12-17T20:35:03Z');
  const call=client({uploaded:true});
  assert.equal(await auditExisting357(call,identity),'CURRENT_OWNER_ONLY');
  assert.equal(await auditExisting357(client(),identity),'NOT_LISTED');
  assert.equal(await auditExisting357(client({uploaded:true,unassigned:true}),identity),'WAITING_FOR_TESTFLIGHT');
  await assert.rejects(verifyApple(call,null,now,identity),/missing_preflight/);
  await assert.rejects(verifyApple(call,{scope:'a'.repeat(64)},now,identity),/audience_changed/);
  for(const key of ['wrong','extra','manual','individual','publicBuild','priorManual','missing'])
    await assert.rejects(auditExisting357(client({uploaded:true,[key]:true}),identity));
});

for(const [pathPart,label,type] of [
  ['buildUploads?','uploads','buildUploads'],['filter[version]','candidate','builds'],
  ['filter[expired]','active_builds','builds'],['/individualTesters?','individual_testers','betaTesters'],
  ['/betaGroups?','groups','betaGroups'],['/betaTesters?','members','betaTesters'],
  ['/builds?limit=','group_builds','builds'],
]){
  test('reject malformed '+label+' rows without disclosing their values',async()=>{
    const clean=client({uploaded:true});
    const row={id:'abcdefab-1234-4321-abcd-000000000001',type};
    for(const [bad,prefix] of [[[null],'wrong_type_'],[[{...row,id:'private@example.invalid'}],'invalid_id_'],
      [[row,{...row,id:row.id.toUpperCase()}],'duplicate_']]){
      const read=async(method,path)=>{
        assert.equal(method,'GET');
        return path.includes(pathPart)?{data:bad}:clean(method,path);
      };
      await assert.rejects(auditExisting357(read,identity),{message:prefix+label});
    }
  });
}

const audit358=opts=>auditExisting358(client({next:true,uploaded:true,uploads:['opaque-358'],...opts}),identity);
test('358 distinguishes upload records, processing, assignment and current access with GET alone',async()=>{
  assert.equal(await audit358({uploaded:false,uploads:[]}),'NOT_LISTED');
  assert.equal(await audit358({uploaded:false}),'UPLOAD_PRESENT');
  assert.equal(await audit358({processing:'PROCESSING'}),'PROCESSING');
  assert.equal(await audit358({unassigned:true}),'WAITING_FOR_TESTFLIGHT');
  assert.equal(await audit358({}),'CURRENT_OWNER_ONLY');
  await assert.rejects(audit358({processing:'FAILED'}),/invalid_build/);
  await assert.rejects(audit358({uploaded:false,uploads:['a','b']}),/duplicate_upload/);
  await assert.rejects(audit358({uploaded:false,uploads:['private@example.invalid']}),/invalid_id_uploads/);
});
for(const key of ['oldUpload','auto','wrong','extra','manual','individual','publicBuild','missing',
  'noPrior','priorManual','priorTester','missing357','manual357','extra357']){
  test('358 audience check rejects '+key,async()=>assert.rejects(audit358({[key]:true})));
}
