import {test} from 'node:test';
import assert from 'node:assert/strict';
import {plan,verifyOwnerOnly} from './route.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(11),peer=id(12),old=id(1),dest=id(2);
const stageOwner=id(91);
const stageGroup='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
const identity=x=>x===stageOwner?'5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad':'other';
const settings={apply:true,identity};
const people=ids=>ids.map(id=>({id,type:'betaTesters'}));
const testers=ids=>people(ids).map(t=>({...t,attributes:{email:
  [owner,stageOwner].includes(t.id)?'owner@example.invalid':'other@example.invalid'}}));
const builds=ids=>ids.map(id=>({id,type:'builds',attributes:{
  expired:false,version:'283',processingState:'VALID',expirationDate:'2100-01-01T00:00:00Z'}}));
const oldGroup={id:old,type:'betaGroups',attributes:{name:'Internal',isInternalGroup:true,hasAccessToAllBuilds:true}};
function mock(modify=()=>{}){
  const groups=[structuredClone(oldGroup)], writes=[];
  const automatic=[peer,owner],manual=[],copies=[],ids=[id(101),id(102)];
  const root='/v1/apps/6803636196';
  async function call(method,path,body){
    const initial=path.startsWith('/v1/betaGroups/'+old+'/');
    if(method==='GET'){
      let data;
      if(path==='/v1/apps/6845691284/betaGroups?limit=200')data=[{
        type:'betaGroups',id:stageGroup,attributes:{isInternalGroup:true,hasAccessToAllBuilds:false,name:'SOLAPATH Staging - Owner'}}];
      else if(path.startsWith('/v1/betaGroups/'+stageGroup+'/betaTesters?'))data=testers([stageOwner]);
      else if(path===root)data={type:'apps',id:'6803636196',attributes:{bundleId:'com.rfgforge.solapath'}};
      else if(path===root+'/betaGroups?limit=200')data=groups;
      else if(path.includes('filter[expired]'))data=builds(ids);
      else if(path.includes('filter[version]')||path.includes('buildUploads?'))data=[];
      else if(path.endsWith('/builds?limit=200'))data=builds(initial?ids:copies);
      else if(path.endsWith('/betaTesters?fields[betaTesters]=email&limit=200'))data=testers(initial?automatic:manual);
      else throw Error('unknown_path');
      const result={data:structuredClone(data)};
      modify(path,result,writes.length);
      return result;
    }
    writes.push([method,path,body]);
    if(path==='/v1/betaGroups' && method==='POST'){
      assert.equal(body.data.relationships.app.data.id,'6803636196');
      assert.deepEqual(body.data.attributes,{name:'SOLAPATH Internal - Manual',isInternalGroup:true,hasAccessToAllBuilds:false});
      groups.push({id:dest,type:'betaGroups',attributes:body.data.attributes});
      return {data:groups.at(-1)};
    }
    if(method==='POST' && path==='/v1/betaGroups/'+dest+'/relationships/builds'){
      assert.deepEqual(body.data,ids.map(id=>({type:'builds',id})));
      copies.push(...ids);
    }else if(method==='POST' && path==='/v1/betaGroups/'+dest+'/relationships/betaTesters'){
      assert.deepEqual(body.data,people([peer]));
      manual.push(peer);
    }else if(method==='DELETE' && path==='/v1/betaGroups/'+old+'/relationships/betaTesters'){
      assert.deepEqual(body.data,people([peer]));
      assert.deepEqual(manual,[peer]);
      assert.deepEqual(copies,ids);
      automatic.splice(automatic.indexOf(peer),1);
    }else throw Error('unapproved_write');
    return {};
  }
  return {call,writes,automatic,manual,copies};
}
test('default is read-only and reports no identities',async()=>{
  const m=mock();
  const result=await plan(m.call,{identity});
  assert.deepEqual(result,{build:356,activeBuilds:2,uploads:0,status:'PREVIEW',automaticTesters:2});
  assert.equal(m.writes.length,0);
});
test('wrong owner stops before writes',async()=>{
  const m=mock();
  await assert.rejects(plan(m.call,{apply:true}),/staging_identity/);
  assert.equal(m.writes.length,0);
});
test('verified tester keeps automatic access and peer retains previous builds',async()=>{
  const m=mock();
  const result=await plan(m.call,settings);
  assert.deepEqual(m.automatic,[owner]);
  assert.deepEqual(m.manual,[peer]);
  assert.equal(m.writes.length,4);
  assert.equal(result.status,'OWNER_ROUTING_VERIFIED');
  assert.equal(result.uploads,0);
  assert.equal(JSON.stringify(result).includes(peer),false);
  assert.equal(JSON.stringify(result).includes('@'),false);
  await assert.rejects(plan(m.call,settings),/unexpected_start/);
  assert.equal(m.writes.length,4);
});
for(const [title,mutate,error,limit] of [
  ['wrong app',(p,r)=>{if(!p.includes('?'))r.data.attributes.bundleId+='.staging';},/wrong_app/,0],
  ['another automatic group',(p,r)=>{if(p.includes('/betaGroups?'))r.data.push({...oldGroup,id:id(6)});},/automatic_count/,0],
  ['other tester missing',(p,r)=>{if(p.includes(old+'/betaTesters?'))r.data=testers([owner]);},/unexpected_start/,0],
  ['unknown build',(p,r)=>{if(p.includes('filter[expired]'))r.data[0].attributes.processingState='PROCESSING';},/unsettled_build/,0],
  ['occupied number',(p,r)=>{if(p.includes('filter[version]'))r.data=builds([id(202)]);},/build_in_use/,0],
  ['pending upload',(p,r)=>{if(p.includes('/buildUploads?'))r.data=[{type:'buildUploads',id:id(99)}];},/build_in_use/,0],
  ['wrong origin',(p,r)=>{if(p.includes('/builds?'))r.links={next:'https://example.org/v1/builds'};},/wrong_page/,0],
  ['missing source build',(p,r)=>{if(p.includes(old+'/builds?'))r.data.pop();},/incomplete_build_access/,0],
  ['group created with link',(p,r,n)=>{if(n && p.includes('/betaGroups?'))r.data[1].attributes.publicLinkEnabled=true;},/unsafe_group/,1],
  ['partial copy',(p,r,n)=>{if(n===2 && p.includes(dest+'/builds?'))r.data.pop();},/build_copy_mismatch/,2],
  ['missing new membership',(p,r,n)=>{if(n===3 && p.includes(dest+'/betaTesters?'))r.data=[];},/manual_members_changed/,3],
  ['new automatic recipient',(p,r,n)=>{if(n===3 && p.includes(old+'/betaTesters?'))r.data=testers([owner,id(23)]);},/automatic_members_changed/,3],
  ['extra access',(p,r,n)=>{if(n===3 && p.includes(dest+'/builds?'))r.data.push(...builds([id(203)]));},/build_copy_mismatch/,3]
])test(title+' stops before removal',async()=>{
  const m=mock(mutate);
  await assert.rejects(plan(m.call,settings),error);
  assert.equal(m.writes.length,limit);
  assert.deepEqual(m.automatic,[peer,owner]);
});
test('no retry on an uncertain removal',async()=>{
  const m=mock();
  let removals=0;
  await assert.rejects(plan(async(...args)=>{
    if(args[0]==='DELETE'){removals++;throw Error('connection_lost');}
    return m.call(...args);
  },settings),/connection_lost/);
  assert.equal(removals,1);
});

test('readback denies two recipients and never writes',async()=>{
  const m=mock();
  await assert.rejects(verifyOwnerOnly(m.call,identity),/not_owner_only/);
  assert.equal(m.writes.length,0);
});
test('readback requires the verified owner and continued coverage',async()=>{
  let drop=false;
  const m=mock((p,r)=>{if(drop && p.includes(dest+'/builds?'))r.data.pop();});
  await plan(m.call,settings);
  assert.equal((await verifyOwnerOnly(m.call,identity)).status,'OWNER_ONLY_READBACK');
  await assert.rejects(verifyOwnerOnly(m.call),/staging_identity/);
  drop=true;
  await assert.rejects(verifyOwnerOnly(m.call,identity),/not_owner_only/);
  assert.equal(m.writes.length,4);
});

for(const [name,path,mutate,err] of [
  ['unverified staging tester',stageGroup,r=>r.data[0].id=owner,/staging_identity/],
  ['second staging tester',stageGroup,r=>r.data.push(...testers([peer])),/staging_identity/],
  ['missing regular email',old,r=>delete r.data[0].attributes.email,/missing_address/],
  ['two matches',old,r=>r.data[0].attributes.email='owner@example.invalid',/owner_mismatch/],
  ['case ambiguity',old,r=>r.data[0].attributes.email='Owner@example.invalid',/owner_mismatch/],
  ['no match',old,r=>r.data[1].attributes.email='else@example.invalid',/owner_mismatch/],
  ['whitespace',old,r=>r.data[1].attributes.email='owner @example.invalid',/missing_address/],
  ['missing reference',stageGroup,r=>delete r.data[0].attributes.email,/missing_address/],
])test(name+' stops without changes',async()=>{
  const m=mock((p,r)=>{if(p.includes(path+'/betaTesters?'))mutate(r);});
  await assert.rejects(plan(m.call,settings),err);
  assert.equal(m.writes.length,0);
});
test('stop if the verified address changes during the run',async()=>{
  const m=mock((p,r,n)=>{
    if(n===3 && p.includes('/betaTesters?')){
      for(const t of r.data)if(t.id===owner||t.id===stageOwner)t.attributes.email='changed@example.invalid';
    }
  });
  await assert.rejects(plan(m.call,settings),/inventory_changed/);
  assert.equal(m.writes.length,3);
  assert.deepEqual(m.automatic,[peer,owner]);
});

test('delayed membership readback retries only reads',async()=>{
  let lag=0;
  const m=mock((p,r,n)=>{if(n===3 && p.includes(dest+'/betaTesters?') && lag++===0)r.data=[];});
  const result=await plan(m.call,{...settings,waitForReadback:async()=>{}});
  assert.equal(result.status,'OWNER_ROUTING_VERIFIED');
  assert.equal(m.writes.length,4);
});
