// This module does not upload an app or grant access to a new build.
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {makeToken} from '../../../../scripts/staging-apple-api-auth.mjs';

const app='6803636196';
const root='/v1/apps/'+app;
const manualName='SOLAPATH Internal - Manual';
const sha=id=>createHash('sha256').update(id).digest('hex');
const owner='5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
const apple='https://api.appstoreconnect.apple.com';
const uuid=id=>typeof id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const require=(ok,reason)=>{if(!ok)throw Error(reason);};
const same=(a,b)=>a.length===b.length && a.every(id=>b.includes(id));
const refs=(type,ids)=>({data:ids.map(id=>({type,id}))});
const groupPath=id=>'/v1/betaGroups/'+id;
const pending=root+'/buildUploads?'+new URLSearchParams({
  'filter[cfBundleVersion]':'356','filter[cfBundleShortVersionString]':'0.3.1','filter[platform]':'IOS',limit:'10'});
const reserved='/v1/builds?filter[app]='+app+'&filter[version]=356&limit=200';
const available='/v1/builds?filter[app]='+app+'&filter[expired]=false&limit=200';

async function list(call,path,type){
  const rows=[];
  let next=path;
  const seen=new Set();
  while(next){
    require(seen.size<12 && !seen.has(next),'pagination');
    seen.add(next);
    const page=await call('GET',next);
    require(Array.isArray(page?.data),'not_a_list');
    for(const r of page.data){
      require(r.type===type && uuid(r.id) && !rows.some(x=>x.id===r.id),'invalid_row');
      rows.push(r);
    }
    next=page.links?.next;
    if(next){
      const u=new URL(next);
      const first=new URL(apple+path);
      require(u.origin===apple && !u.username && !u.password && u.pathname===first.pathname &&
        [...first.searchParams].every(([key,v])=>key==='limit' || (u.searchParams.getAll(key).length===1 && u.searchParams.get(key)===v)),
        'wrong_page');
      next=u.pathname+u.search;
    }
  }
  return rows;
}

const stage='/v1/apps/6845691284';
const ownerGroup='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
function email(t){
  const value=t.attributes?.email;
  require(typeof value==='string' && /^[^@\s]+@[^@\s]+$/.test(value),'missing_address');
  return value;
}

// Tester resource identifiers may differ by app. Anchor the comparison in the
// existing, verified Staging owner group. Never serialize email addresses.
async function verifiedAddress(call,identity){
  const groups=await list(call,stage+'/betaGroups?limit=200','betaGroups');
  const g=groups.find(x=>x.id===ownerGroup);
  require(g?.attributes?.name==='SOLAPATH Staging - Owner' &&
    g.attributes.isInternalGroup===true && g.attributes.hasAccessToAllBuilds===false &&
    !g.attributes.publicLinkEnabled && !g.attributes.publicLink,'staging_group');
  const members=await list(call,groupPath(ownerGroup)+'/betaTesters?fields[betaTesters]=email&limit=200','betaTesters');
  require(members.length===1 && identity(members[0].id)===owner,'staging_identity');
  return email(members[0]);
}

async function snapshot(call,identity){
  const {data}=await call('GET',root);
  require(data?.type==='apps' && data.id===app && data.attributes?.bundleId==='com.rfgforge.solapath','wrong_app');
  const [groups,builds,existing,uploads]=await Promise.all([
    list(call,root+'/betaGroups?limit=200','betaGroups'),list(call,available,'builds'),
    list(call,reserved,'builds'),list(call,pending,'buildUploads')]);
  require(!existing.length && !uploads.length,'build_in_use');
  require(groups.every(g=>typeof g.attributes?.isInternalGroup==='boolean'),'unknown_group');
  const internal=groups.filter(g=>g.attributes.isInternalGroup);
  require(internal.every(g=>typeof g.attributes.hasAccessToAllBuilds==='boolean' &&
    (g.attributes.publicLinkEnabled===false || g.attributes.publicLinkEnabled==null) && !g.attributes.publicLink),
    'unsafe_group');
  const auto=internal.filter(g=>g.attributes.hasAccessToAllBuilds);
  require(auto.length===1,'automatic_count');
  const old=auto[0].id;
  const named=groups.filter(g=>g.attributes.name===manualName);
  require(named.length<=1 && named.every(g=>internal.includes(g) && !g.attributes.hasAccessToAllBuilds),
    'manual_conflict');
  const manual=named[0]?.id;
  async function members(id){
    if(!id)return [];
    return list(call,groupPath(id)+'/betaTesters?fields[betaTesters]=email&limit=200','betaTesters');
  }
  async function buildsFor(id){
    if(!id)return [];
    return (await list(call,groupPath(id)+'/builds?limit=200','builds')).map(t=>t.id);
  }
  const [testers,manualTesters,activeGroup,copied,address]=await Promise.all([
    members(old),members(manual),buildsFor(old),buildsFor(manual),verifiedAddress(call,identity)]);
  require(testers.length>=1 && testers.length<=2,'unexpected_count');
  const exact=testers.filter(t=>email(t)===address);
  require(exact.length===1 && testers.filter(t=>email(t).toLowerCase()===address.toLowerCase()).length===1,
    'owner_mismatch');
  const own=exact[0].id;
  const all=testers.map(t=>t.id);
  const other=manualTesters.map(t=>t.id);
  const peer=all.find(id=>id!==own);
  for(const t of manualTesters){
    require(email(t).toLowerCase()!==address.toLowerCase(),'owner_in_manual');
    if(peer && peer===t.id)require(email(t)===email(testers.find(u=>u.id===peer)),'peer_changed');
  }
  const active=[];
  for(const b of builds){
    const a=b.attributes;
    if(['FAILED','INVALID'].includes(a?.processingState))continue;
    require(a?.processingState==='VALID' && a.expired===false && Number.isFinite(Date.parse(a.expirationDate)) &&
      /^[1-9][0-9]*$/.test(a.version) && Number(a.version)<356,'unsettled_build');
    if(Date.parse(a.expirationDate)>Date.now())active.push(b.id);
  }
  require(active.length>0 && active.every(id=>activeGroup.includes(id)),'incomplete_build_access');
  return {old,manual,all,other,own,peer,active,copied,address};
}

// Run a fresh, separate preflight before any future upload. Never use a stale receipt.
export async function verifyOwnerOnly(call,identity=sha){
  const current=await snapshot(call,identity);
  require(current.all.length===1 && current.all[0]===current.own && current.manual &&
    current.other.length===1 && current.other[0]!==current.own &&
    current.active.every(id=>current.copied.includes(id)), 'not_owner_only');
  return {status:'OWNER_ONLY_READBACK',build:356,automaticTesters:1,manualTesters:1,
    activeBuilds:current.active.length,uploads:0};
}

export async function plan(call, options={}){
  const identity=options.identity??sha;
  const before=await snapshot(call,identity);
  const {old,own,peer,active}=before;
  require(before.all.length===2 && peer && !before.manual,'unexpected_start');
  const summary={build:356,activeBuilds:active.length,uploads:0};
  if(!options.apply)return {...summary,status:'PREVIEW',automaticTesters:2};
  const created=await call('POST','/v1/betaGroups',{data:{type:'betaGroups',
    attributes:{name:manualName,isInternalGroup:true,hasAccessToAllBuilds:false},
    relationships:{app:{data:{type:'apps',id:app}}}}});
  const dest=created?.data?.id;
  require(created?.data?.type==='betaGroups' && uuid(dest) && dest!==old,'creation_unconfirmed');
  async function verify(stage){
    // Only read again if Apple has not reflected the last acknowledged write.
    // The full exact checks below are still mandatory. No write gets retried.
    let now=await snapshot(call,identity);
    if(options.waitForReadback){
      for(const delay of [1000,2000,4000]){
        const stale=(stage===0 && !now.manual) ||
          (stage===1 && now.copied.length<active.length) ||
          (stage===2 && now.other.length===0) ||
          (stage===3 && now.all.length===2);
        if(!stale)break;
        await options.waitForReadback(delay);
        now=await snapshot(call,identity);
      }
    }
    require(now.old===old && now.manual===dest && now.own===own && now.address===before.address && same(now.active,active),'inventory_changed');
    require(same(now.all,stage===3?[own]:[own,peer]),'automatic_members_changed');
    require(same(now.copied,stage>=1?active:[]),'build_copy_mismatch');
    require(same(now.other,stage>=2?[peer]:[]),'manual_members_changed');
  }
  await verify(0);
  const manual=groupPath(dest)+'/relationships/';
  for(let i=0;i<active.length;i+=50)
    await call('POST',manual+'builds',refs('builds',active.slice(i,i+50)));
  await verify(1);
  await call('POST',manual+'betaTesters',refs('betaTesters',[peer]));
  await verify(2);
  // Only remove the old membership after both accounts and every build were read back.
  await call('DELETE',groupPath(old)+'/relationships/betaTesters',refs('betaTesters',[peer]));
  await verify(3);
  return {...summary,status:'OWNER_ROUTING_VERIFIED',automaticTesters:1,manualTesters:1,originalAccessPreserved:true};
}

async function send(method,path,payload){
  const response=await fetch(apple+path,{method,redirect:'error',signal:AbortSignal.timeout(18000),
    headers:{Authorization:'Bearer '+makeToken(process.env),'Content-Type':'application/json'},
    body:payload?JSON.stringify(payload):undefined});
  require(response.ok,'apple_'+method.toLowerCase()+'_'+response.status);
  return response.status===204?{}:response.json();
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  let step='preflight';
  try{
    const e=process.env;
    require(e.CM_BRANCH==='codex/customer-356-audience-match' && /^[a-f0-9]{40}$/.test(e.CM_COMMIT) &&
      e.REVIEWED_COMMIT===e.CM_COMMIT && !e.CM_PULL_REQUEST_NUMBER && !e.CM_TAG,'wrong_source');
    const apply=e.AUDIENCE_OPERATION==='preserve-current-builds-owner-future-only';
    const guarded=async(method,path,body)=>{
      if(method!=='GET'){
        require(apply,'read_only');
        step=method==='DELETE'?'switch':path.endsWith('/builds')?'copy':path.endsWith('/betaTesters')?'link':'create';
      }
      return send(method,path,body);
    };
    const result=e.AUDIENCE_OPERATION==='verify-only'?await verifyOwnerOnly(guarded):await plan(guarded,{apply,waitForReadback:ms=>new Promise(ok=>setTimeout(ok,ms))});
    console.log(JSON.stringify({...result,source:e.CM_COMMIT}));
  }catch(error){
    console.log(JSON.stringify({status:'AUDIENCE_STOPPED',step,reason:/^[a-z_0-9]+$/.test(error.message)?error.message:'unknown'}));
    process.exitCode=1;
  }
}
