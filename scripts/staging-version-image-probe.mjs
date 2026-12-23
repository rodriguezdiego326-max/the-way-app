// Diagnostic only. No qualification receipt, signing, deployment, review, or metadata writes.
import {createHash} from 'node:crypto';
import {makeToken} from './staging-apple-api-auth.mjs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const ORIGIN='https://api.appstoreconnect.apple.com';
const APP='6845691284', SKU='com.rfgforge.solapath.staging.family.monthly';
// Match the reviewed opaque IDs without publishing those IDs on the public repository.
const GROUP_DIGEST='8d0b89d63c3d58d6f77cc64b4243755b746f84d27c2630705a7615c1889758e2', SUB_DIGEST='23deae002c4c690b9067be43eb953044fb3c1ebbd57d14940f37334fa2bc29ef';
const DRAFT_DIGEST='6b10cb126c01e2e361512fb47b78008744c6a1c1c0ac2cecb2a11671150cae27';
const digest=x=>createHash('sha256').update(x).digest('hex');
const BRANCH='codex/solapath-staging-version-image-probe-20261223';
const activation='owner-read-only-version-image-5min-20261223';
const idOK=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const state=x=>typeof x==='string'&&/^[A-Z][A-Z_]{1,63}$/.test(x)?x:null;
const need=(x,code)=>{if(!x)throw Error(code)};
const item=(x,t)=>x?.type===t&&idOK(x.id);
const q=(path,params={})=>path+'?'+new URLSearchParams(params).toString();
const paged=(path,params={})=>q(path,{limit:'200',...params});
const errorCode=e=>/^(?:http_\d{3}|read_[a-z_]+|bad_[a-z_]+|identity_[a-z_]+|pagination_[a-z_]+|deadline|budget)$/.test(e?.message??'')?e.message:'read_unavailable';
const checked=(fn)=>Promise.resolve().then(fn).then(x=>({status:'READ',...x})).catch(e=>({status:'UNAVAILABLE',reason:errorCode(e)}));
function checkCollection(data,type){need(Array.isArray(data)&&data.every(x=>item(x,type))&&new Set(data.map(x=>x.id)).size===data.length,'bad_collection');}
// Transport has a constant method and destination. Pagination cannot change endpoint or fixed query values.
export function makeReader(token,fetcher=fetch){
 let calls=0;const end=Date.now()+60000;
 async function one(url){
  need(Date.now()<end,'deadline');need(++calls<=16,'budget');
  need(url.origin===ORIGIN&&url.pathname.startsWith('/v1/')&&!url.username&&!url.password&&!url.hash,'read_unsafe_url');
  const res=await fetcher(url.href,{method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(9000,end-Date.now()))),headers:{Authorization:'Bearer '+token(),Accept:'application/json'}});
  need(!res.redirected,'read_redirect');need(res.ok,'http_'+res.status);
  let bytes=0;const chunks=[];need(res.body,'bad_body');
  for await(const chunk of res.body){bytes+=chunk.byteLength;need(bytes<=2*1024*1024,'bad_body_size');chunks.push(Buffer.from(chunk));}
  const j=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  need(j&&typeof j==='object'&&!Array.isArray(j)&&!j.errors,'bad_response');return j;
 }
 function first(path){need(typeof path==='string'&&path.startsWith('/v1/')&&!path.includes('://')&&!path.includes('#')&&!path.includes('..'),'read_unsafe_path');return new URL(path,ORIGIN);}
 return {async document(path){return await one(first(path));},async list(path,type){
  const orig=first(path);let url=orig;const rows=[],included=[];const seen=new Set();
  for(let page=0;page<4;page++){
   need(!seen.has(url.href),'pagination_loop');seen.add(url.href);
   const j=await one(url);need(Array.isArray(j.data),'bad_collection');rows.push(...j.data);
   if(Array.isArray(j.included))included.push(...j.included);
   if(!j.links?.next){
    checkCollection(rows,type);
    if(Number.isInteger(j.meta?.paging?.total))need(j.meta.paging.total===rows.length,'pagination_total_mismatch');
    return {rows,included};
   }
   need(typeof j.links.next==='string','pagination_link_invalid');const next=new URL(j.links.next,ORIGIN);
   need(next.origin===ORIGIN&&next.pathname===orig.pathname&&!next.username&&!next.password&&!next.hash,'pagination_scope_mismatch');
   for(const [k,v] of orig.searchParams)if(k!=='limit')need(next.searchParams.get(k)===v,'pagination_query_mismatch');
   for(const [k] of next.searchParams)need(orig.searchParams.has(k)||k==='cursor'||k==='limit','pagination_query_mismatch');
   url=next;
  }
  throw Error('pagination_limit');
 }};
}

// Explicit typed relationship classification; absent or links-only is NOT a negative match.
function linkage(obj,key,type,expected){
 const rel=obj?.relationships?.[key];
 if(!rel || !Object.hasOwn(rel,'data')) return rel?.links?'LINKS_ONLY':'OMITTED';
 if(rel.data===null)return 'NULL';
 if(!item(rel.data,type))return 'MALFORMED';
 return expected===undefined?'PRESENT':rel.data.id===expected?'MATCHED':'MISMATCH';
}

// Use only fields explicitly requested on the version and review-image resources.
// The exact draft is bound by discovery under the exact subscription and an ID digest.
const TYPE='subscriptionImages', DRAFT_TYPE='subscriptionVersions';
const versionFields='version,state,subscription,image,images';
const assetFields='fileSize,assetDeliveryState';
function classifyData(j,type){
 if(!Object.hasOwn(j,'data'))return j.links?'LINKS_ONLY':'OMITTED';
 if(j.data===null)return 'NULL';
 if(!item(j.data,type))return 'MALFORMED';
 return 'PRESENT';
}
function classifyMany(obj,key,type,expected){
 const rel=obj?.relationships?.[key];
 if(!rel||!Object.hasOwn(rel,'data'))return rel?.links?'LINKS_ONLY':'OMITTED';
 if(rel.data===null)return 'NULL';
 if(!Array.isArray(rel.data)||!rel.data.every(x=>item(x,type))||new Set(rel.data.map(x=>x.id)).size!==rel.data.length)return 'MALFORMED';
 if(!rel.data.length)return 'EMPTY';
 return expected===undefined?'PRESENT':rel.data.some(x=>x.id===expected)?'MATCHED':'MISMATCH';
}
function asset(x){
 const a=x?.attributes??{},d=a.assetDeliveryState;
 const deliveryState=(!Object.hasOwn(a,'assetDeliveryState'))?'OMITTED':d===null?'NULL':typeof d!=='object'||Array.isArray(d)?'MALFORMED':state(d.state)??'MALFORMED';
 return {deliveryState,positiveFileSize:Number.isSafeInteger(a.fileSize)?a.fileSize>0:null,
  errorCount:Array.isArray(d?.errors)?d.errors.length:null,
  warningCount:Array.isArray(d?.warnings)?d.warnings.length:null};
}
export async function inspect(r,emit=()=>{}){
 const result={kind:'STAGING_DRAFT_VERSION_IMAGE_DIAGNOSTIC',readOnly:true,qualification:false,publicDistributionAuthorized:false,app:APP,checks:{}};
 async function record(k,fn){const v=await checked(fn);result.checks[k]=v;emit({kind:k,...v});return v;}
 let GROUP,SUB,DRAFT,IMAGE,versionRow;
 const identity=await record('identity',async()=>{
  let {rows}=await r.list(paged('/v1/apps/'+APP+'/subscriptionGroups',{'fields[subscriptionGroups]':'referenceName'}),'subscriptionGroups');
  const groups=rows.filter(x=>digest(x.id)===GROUP_DIGEST);
  need(groups.length===1,'identity_group_mismatch');GROUP=groups[0].id;
  ({rows}=await r.list(paged('/v1/subscriptionGroups/'+GROUP+'/subscriptions',{'fields[subscriptions]':'productId,state,subscriptionPeriod'}),'subscriptions'));
  const found=rows.filter(x=>digest(x.id)===SUB_DIGEST&&x.attributes?.productId===SKU);
  need(found.length===1&&rows.filter(x=>x.attributes?.productId===SKU).length===1,'identity_sku_mismatch');SUB=found[0].id;
  return {exact:true,parentState:state(found[0].attributes.state),period:state(found[0].attributes.subscriptionPeriod)};
 });
 if(identity.status!=='READ'||!identity.exact){result.outcome='IDENTITY_NOT_VERIFIED';return result;}
 const version=await record('exactDraft',async()=>{
  const {rows}=await r.list(paged('/v1/subscriptions/'+SUB+'/versions',{'fields[subscriptionVersions]':versionFields}),DRAFT_TYPE);
  const draft=rows.filter(x=>x.attributes?.state==='PREPARE_FOR_SUBMISSION'),matched=draft.filter(x=>digest(x.id)===DRAFT_DIGEST);
  if(draft.length!==1||matched.length!==1)return {count:rows.length,draftCount:draft.length,exact:false};
  versionRow=matched[0];const parent=linkage(versionRow,'subscription','subscriptions',SUB);
  if(['NULL','MALFORMED','MISMATCH'].includes(parent))return {count:rows.length,draftCount:draft.length,exact:false,parent};
  DRAFT=versionRow.id;
  return {count:rows.length,draftCount:draft.length,exact:true,draftState:state(versionRow.attributes?.state),draftIdDigest:digest(DRAFT),parent,
    nestedImage:linkage(versionRow,'image',TYPE),nestedImages:classifyMany(versionRow,'images',TYPE)};
 });
 if(version.status!=='READ'||!version.exact){result.outcome='EXACT_DRAFT_NOT_VERIFIED';return result;}
 const base='/v1/subscriptionVersions/'+DRAFT;
 // Singular version-specific relationship is the exact review-image association. Never follow response links.
 const rel=await record('draftReviewImageRelationship',async()=>{
  const j=await r.document(base+'/relationships/image');const classification=classifyData(j,TYPE);
  if(classification==='PRESENT')IMAGE=j.data.id;
  return {classification,imageIdDigest:IMAGE?digest(IMAGE):null,
    nestedImage:IMAGE?linkage(versionRow,'image',TYPE,IMAGE):linkage(versionRow,'image',TYPE),
    nestedImages:IMAGE?classifyMany(versionRow,'images',TYPE,IMAGE):classifyMany(versionRow,'images',TYPE)};
 });
 // Dedicated scoped resource and bounded collection remain independently informative if linkage is unavailable or null.
 const direct=await record('draftReviewImage',async()=>{
  const j=await r.document(q(base+'/image',{'fields[subscriptionImages]':assetFields}));const classification=classifyData(j,TYPE);
  if(classification!=='PRESENT')return {classification,exactImageIdMatch:null};
  const directRow=j.data;
  return {classification,exactImageIdMatch:IMAGE?directRow.id===IMAGE:null,imageIdDigest:digest(directRow.id),...asset(directRow)};
 });
 const images=await record('draftImages',async()=>{
  const {rows}=await r.list(paged(base+'/images',{'fields[subscriptionImages]':assetFields}),TYPE);
  const chosen=IMAGE?rows.filter(x=>x.id===IMAGE):[];
  return {count:rows.length,exactImageIdMatch:IMAGE?chosen.length===1:null,matchingAsset:chosen.length===1?asset(chosen[0]):null,
    completeCount:rows.filter(x=>asset(x).deliveryState==='COMPLETE').length};
 });
 const nestedConflict=rel.status==='READ'&&(['MISMATCH','NULL','MALFORMED'].includes(rel.nestedImage)||['MISMATCH','NULL','MALFORMED','EMPTY'].includes(rel.nestedImages));
 const matched=rel.status==='READ'&&rel.classification==='PRESENT'&&!nestedConflict&&direct.status==='READ'&&direct.classification==='PRESENT'&&direct.exactImageIdMatch===true&&direct.deliveryState==='COMPLETE'&&direct.positiveFileSize===true&&(direct.errorCount===null||direct.errorCount===0);
 // The singular relationship and exact singular resource establish review-image attachment. Treat plural disagreement
 // as an additional unresolved inconsistency, not permission to ignore the singular result.
 const pluralConflict=images.status==='READ'&&images.exactImageIdMatch===false;
 const pluralAssetConflict=images.status==='READ'&&images.exactImageIdMatch===true&&images.matchingAsset?.deliveryState!=='COMPLETE'&&images.matchingAsset?.deliveryState!=='OMITTED';
 result.outcome=matched&&!pluralConflict&&!pluralAssetConflict?'EXACT_DRAFT_REVIEW_IMAGE_COMPLETE_DIAGNOSTIC_ONLY':
  rel.status==='READ'&&rel.classification==='NULL'&&direct.status==='READ'&&direct.classification==='NULL'&&images.status==='READ'&&images.count===0?'EXACT_DRAFT_REVIEW_IMAGE_NULL_AND_LIST_EMPTY_DIAGNOSTIC_ONLY':
  'EXACT_DRAFT_REVIEW_IMAGE_UNVERIFIED_DIAGNOSTIC_ONLY';
 return result;
}
async function main(env){
 const git=x=>execFileSync('git',['rev-parse',x],{encoding:'utf8'}).trim();
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 need(env.CM_BRANCH===BRANCH&&env.CM_COMMIT===source&&env.REVIEWED_COMMIT===source&&env.REVIEWED_TREE===tree&&env.CM_BUILD_DIR===resolve('.')&&!!env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS&&env.ACTIVATION===activation,'identity_wrong_execution_context');
 const result=await inspect(makeReader(()=>makeToken(env)),v=>console.log(JSON.stringify(v)));
 const receipt={...result,sourceCommit:source,sourceTree:tree,observedAt:new Date().toISOString()};
 mkdirSync('out',{recursive:true,mode:0o700});writeFileSync('out/redacted-version-image.json',JSON.stringify(receipt)+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({kind:'diagnostic_finished',outcome:result.outcome,sourceCommit:source,sourceTree:tree,readOnly:true,qualification:false}));
 if(result.outcome==='IDENTITY_NOT_VERIFIED'||result.outcome==='EXACT_DRAFT_NOT_VERIFIED')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main(process.env).catch(e=>{console.error(errorCode(e));process.exitCode=1;});
