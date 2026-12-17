// This module does not upload an app or grant access to a new build.
import {createHash} from 'node:crypto';

const app='6803636196';
const root='/v1/apps/'+app;
const manualName='SOLAPATH Internal - Manual';
const sha=id=>createHash('sha256').update(id).digest('hex');
const owner='5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
const apple='https://api.appstoreconnect.apple.com';
const uuid=id=>typeof id==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const require=(ok,reason)=>{if(!ok)throw Error(reason);};
const groupPath=id=>'/v1/betaGroups/'+id;
const pending=version=>root+'/buildUploads?'+new URLSearchParams({
  'filter[cfBundleVersion]':version,'filter[cfBundleShortVersionString]':'0.3.1','filter[platform]':'IOS',limit:'10'});
const reserved=version=>'/v1/builds?filter[app]='+app+'&filter[version]='+version+'&limit=200';
const available='/v1/builds?filter[app]='+app+'&filter[expired]=false&limit=200';

async function list(call,path,type){
  // Labels are fixed here. Neither the URL nor any Apple data may reach logs.
  const label=path.includes('filter[version]=')?'candidate':path===available?'active_builds':
    type==='buildUploads'?'uploads':path.includes('/individualTesters?')?'individual_testers':
    path.includes('/builds?')?'group_builds':path.includes('/betaTesters?')?'members':'groups';
  const rows=[];
  const ids=new Set();
  let next=path;
  const seen=new Set();
  while(next){
    require(seen.size<12 && !seen.has(next),'pagination');
    seen.add(next);
    const page=await call('GET',next);
    require(Array.isArray(page?.data),'not_a_list');
    for(const r of page.data){
      require(r?.type===type,'wrong_type_'+label);
      // Upload IDs are opaque and used only for counting. Never interpolate them into paths.
      require(type==='buildUploads' ? typeof r.id==='string' && /^[a-zA-Z0-9._~+=/-]{1,256}$/.test(r.id) :
        uuid(r.id),'invalid_id_'+label);
      require(!ids.has(r.id.toLowerCase()),'duplicate_'+label);
      ids.add(r.id.toLowerCase());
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

async function snapshot(call,identity,candidate,target){
  const {data}=await call('GET',root);
  require(data?.type==='apps' && data.id===app && data.attributes?.bundleId==='com.rfgforge.solapath','wrong_app');
  const [groups,builds,existing,uploads]=await Promise.all([
    list(call,root+'/betaGroups?limit=200','betaGroups'),list(call,available,'builds'),
    list(call,reserved(target),'builds'),list(call,pending(target),'buildUploads')]);
  if(!candidate)require(!existing.length && !uploads.length,'build_in_use');
  else require(existing.length===1 && existing[0].id===candidate && uploads.length<=1,'wrong_candidate');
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
  // Existing private builds must still belong exclusively to the automatic owner.
  const prior=[];
  for(const version of (target==='358'?['356','357']:['356'])){
    const previous=builds.filter(b=>b.attributes?.version===version);
    require(previous.length===1 && previous[0].attributes.buildAudienceType==='INTERNAL_ONLY' &&
      previous[0].attributes.processingState==='VALID' && activeGroup.includes(previous[0].id) &&
      !copied.includes(previous[0].id),'prior_owner_build');
    const id=previous[0].id;
    require(!(await list(call,'/v1/builds/'+id+'/individualTesters?limit=200','betaTesters')).length,'prior_individual');
    prior.push(id);
  }
  const active=[];
  for(const b of builds){
    if(candidate && b.id===candidate)continue;
    const a=b.attributes;
    if(['FAILED','INVALID'].includes(a?.processingState))continue;
    require(a?.processingState==='VALID' && a.expired===false && Number.isFinite(Date.parse(a.expirationDate)) &&
      /^[1-9][0-9]*$/.test(a.version) && Number(a.version)<Number(target),'unsettled_build');
    if(prior.includes(b.id))require(Date.parse(a.expirationDate)>Date.now(),'prior_expired');
    else if(Date.parse(a.expirationDate)>Date.now())active.push(b.id);
  }
  require(active.length>0 && active.every(id=>activeGroup.includes(id)),'incomplete_build_access');
  let assigned=false;
  {
    for(const group of groups){
      const ids=group.id===old?activeGroup:group.id===manual?copied:await buildsFor(group.id);
      require(group.id===old || prior.every(id=>!ids.includes(id)),'prior_group');
      if(candidate && ids.includes(candidate)){
        require(group.id===old,'unintended_group');
        assigned=true;
      }
    }
  }
  return {prior:target==='357'?prior[0]:prior,old,manual,all,other,own,peer,active,copied,address,assigned};
}

// Run a fresh, separate preflight before any future upload. Never use a stale receipt.
export async function verifyOwnerOnly(call,identity=sha,candidate=undefined){
  return checkAudience(call,identity,candidate,'357');
}

async function checkAudience(call,identity,candidate,target){
  const current=await snapshot(call,identity,candidate,target);
  require(current.all.length===1 && current.all[0]===current.own && current.manual &&
    current.other.length===1 && current.other[0]!==current.own &&
    current.active.every(id=>current.copied.includes(id)), 'not_owner_only');
  return {scope:sha(JSON.stringify([current.prior,current.old,current.manual,current.own,current.other[0],current.address])),assigned:current.assigned,status:'OWNER_ONLY_READBACK',build:Number(target),automaticTesters:1,manualTesters:1,
    activeBuilds:current.active.length,uploads:0};
}


export async function verifyApple(call,before,started,identity=sha){
  require(/^[a-f0-9]{64}$/.test(before?.scope),'missing_preflight');
  return inspect(call,before,started,identity);
}

// Independent current assignment check for the already uploaded Build 357.
// This cannot issue a delivery receipt or attest to historical scope continuity.
export async function auditExisting357(call,identity=sha){
  const state=await inspect(call,null,Date.parse('2026-12-17T20:35:03Z'),identity);
  return state==='OWNER_AVAILABLE'?'CURRENT_OWNER_ONLY':state;
}

// This GET-only check is independent of the original upload job. It cannot
// certify the audience during the interval between the two observations.
export async function auditExisting358(call,identity=sha){
  const state=await inspect(call,null,Date.parse('2026-12-17T21:15:35Z'),identity,'358');
  if(state==='NOT_LISTED'){
    const uploads=await list(call,pending('358'),'buildUploads');
    require(uploads.length<=1,'duplicate_upload');
    return uploads.length?'UPLOAD_PRESENT':state;
  }
  return state==='OWNER_AVAILABLE'?'CURRENT_OWNER_ONLY':state;
}

async function inspect(call,before,started,identity,target='357'){
  const rows=await list(call,reserved(target),'builds');
  require(rows.length<=1,'duplicate_build');
  if(!rows.length)return 'NOT_LISTED';
  const {id,attributes:a}=rows[0];
  require(a.version===target && !['FAILED','INVALID'].includes(a.processingState),'invalid_build');
  if(a.processingState!=='VALID')return 'PROCESSING';
  require(a.buildAudienceType==='INTERNAL_ONLY' && a.expired===false && Date.parse(a.expirationDate)>Date.now() &&
    Date.parse(a.uploadedDate)>=started-120000 && Date.parse(a.uploadedDate)<=Date.now()+120000,'unexpected_scope');
  const path='/v1/builds/'+id;
  const [appRecord,version,testers,beta,after]=await Promise.all([
    call('GET',path+'/app'),call('GET',path+'/preReleaseVersion'),
    list(call,path+'/individualTesters?limit=200','betaTesters'),call('GET',path+'/buildBetaDetail'),
    checkAudience(call,identity,id,target)]);
  require(appRecord.data?.id===app && version.data?.attributes?.version==='0.3.1' &&
    version.data.attributes.platform==='IOS' && testers.length===0,'wrong_release');
  if(before)require(after.scope===before.scope,'audience_changed');
  if(!after.assigned || beta.data?.attributes?.internalBuildState!=='IN_BETA_TESTING')return 'WAITING_FOR_TESTFLIGHT';
  return 'OWNER_AVAILABLE';
}
