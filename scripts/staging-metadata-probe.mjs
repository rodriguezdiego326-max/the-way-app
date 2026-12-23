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
const digest=x=>createHash('sha256').update(x).digest('hex');
const BRANCH='codex/solapath-staging-metadata-probe-20261223';
const activation='owner-read-only-version-metadata-5min-20261223';
const idOK=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(x);
const state=x=>typeof x==='string'&&/^[A-Z][A-Z_]{1,63}$/.test(x)?x:null;
const yes=x=>typeof x==='boolean'?x:null;
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
const date=x=>x===null?null:typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)?x:undefined;
const price=x=>typeof x==='string'&&/^\d{1,7}(?:\.\d{1,4})?$/.test(x)?x:null;
const rid=(x,k)=>x?.relationships?.[k]?.data;
const relation=(x,k,t,i)=>rid(x,k)?.type===t&&rid(x,k)?.id===i;
const need=(x,code)=>{if(!x)throw Error(code)};
const item=(x,t)=>x?.type===t&&idOK(x.id);
const q=(path,params={})=>path+'?'+new URLSearchParams(params).toString();
const paged=(path,params={})=>q(path,{limit:'200',...params});
const errorCode=e=>/^(?:http_\d{3}|read_[a-z_]+|bad_[a-z_]+|identity_[a-z_]+|pagination_[a-z_]+|deadline|budget)$/.test(e?.message??'')?e.message:'read_unavailable';
const checked=(fn)=>Promise.resolve().then(fn).then(x=>({status:'READ',...x})).catch(e=>({status:'UNAVAILABLE',reason:errorCode(e)}));
function checkCollection(data,type){need(Array.isArray(data)&&data.every(x=>item(x,type))&&new Set(data.map(x=>x.id)).size===data.length,'bad_collection');}
function versionSummary(x,parentRel,parentType,parentId){
 need(!rid(x,parentRel)||relation(x,parentRel,parentType,parentId),'identity_version_parent_mismatch');
 return {id:x.id,state:state(x.attributes?.state),version: Number.isSafeInteger(x.attributes?.version)?x.attributes.version:null,parentLinkPresent:!!rid(x,parentRel)};
}
function localizationSummary(rows,group,expectedVersion){
 if(expectedVersion)for(const x of rows)need(!rid(x,'version')||relation(x,'version',group?'subscriptionGroupVersions':'subscriptionVersions',expectedVersion),'identity_localization_mismatch');
 const en=rows.filter(x=>x.attributes?.locale==='en-US');
 const a=en.length===1?en[0].attributes:null;
 return {count:rows.length,enUSCount:en.length,displayNamePresent:a?nonempty(a.name):en.length===0?false:null,
  ...(group?{customAppNamePresent:a?nonempty(a.customAppName):null}:{descriptionPresent:a?nonempty(a.description):en.length===0?false:null}),
  enUSVersionRelationshipPresent:expectedVersion&&en.length===1?relation(en[0],'version',group?'subscriptionGroupVersions':'subscriptionVersions',expectedVersion):null,
  ...(expectedVersion?{}:{enUSLegacyState:a?state(a.state):null})};
}
// Transport has a constant method and destination. Pagination cannot change endpoint or fixed query values.
export function makeReader(token,fetcher=fetch){
 let calls=0;const end=Date.now()+100000;
 async function one(url){
  need(Date.now()<end,'deadline');need(++calls<=42,'budget');
  need(url.origin===ORIGIN&&url.pathname.startsWith('/v1/')&&!url.username&&!url.password&&!url.hash,'read_unsafe_url');
  const res=await fetcher(url.href,{method:'GET',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(Math.max(1,Math.min(9000,end-Date.now()))),headers:{Authorization:'Bearer '+token(),Accept:'application/json'}});
  need(!res.redirected,'read_redirect');need(res.ok,'http_'+res.status);
  let bytes=0;const chunks=[];need(res.body,'bad_body');
  for await(const chunk of res.body){bytes+=chunk.byteLength;need(bytes<=2*1024*1024,'bad_body_size');chunks.push(Buffer.from(chunk));}
  const j=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  need(j&&Object.hasOwn(j,'data')&&!j.errors,'bad_response');return j;
 }
 function first(path){need(typeof path==='string'&&path.startsWith('/v1/')&&!path.includes('://')&&!path.includes('#')&&!path.includes('..'),'read_unsafe_path');return new URL(path,ORIGIN);}
 return {async single(path){return (await one(first(path))).data;},async list(path,type){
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
export async function inspect(r,emit=()=>{},today=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Chicago'}).format(new Date())){
 const result={kind:'STAGING_TARGETED_METADATA_DIAGNOSTIC',readOnly:true,qualification:false,publicDistributionAuthorized:false,app:APP,checks:{}};
 async function record(k,fn){const v=await checked(fn);result.checks[k]=v;emit({kind:k,...v});return v;}
 let a,GROUP,SUB;
 const identity=await record('identity',async()=>{
  let {rows}=await r.list(paged('/v1/apps/'+APP+'/subscriptionGroups',{'fields[subscriptionGroups]':'referenceName'}),'subscriptionGroups');
  const groups=rows.filter(x=>digest(x.id)===GROUP_DIGEST);
  need(groups.length===1,'identity_group_mismatch');GROUP=groups[0].id;
  ({rows}=await r.list(paged('/v1/subscriptionGroups/'+GROUP+'/subscriptions',{'fields[subscriptions]':'productId,state,subscriptionPeriod,familySharable,groupLevel,multiSeatStatus'}),'subscriptions'));
  const match=rows.filter(x=>digest(x.id)===SUB_DIGEST&&x.attributes?.productId===SKU);
  need(match.length===1&&rows.filter(x=>x.attributes?.productId===SKU).length===1,'identity_sku_mismatch');
  SUB=match[0].id;result.group=GROUP;result.subscription=SUB;
  a=match[0].attributes;return {exact:true,parentState:state(a.state),period:state(a.subscriptionPeriod),familySharable:yes(a.familySharable),groupLevel:Number.isInteger(a.groupLevel)?a.groupLevel:null,multiSeatStatus:state(a.multiSeatStatus)};
 });
 if(identity.status!=='READ'||!identity.exact){result.outcome='IDENTITY_NOT_VERIFIED';return result;}
 const s='/v1/subscriptions/'+SUB,g='/v1/subscriptionGroups/'+GROUP;
 async function versions(group){
  const path=group?g:s, type=group?'subscriptionGroupVersions':'subscriptionVersions',rel=group?'subscriptionGroup':'subscription',parent=group?'subscriptionGroups':'subscriptions',id=group?GROUP:SUB;
  const {rows}=await r.list(paged(path+'/versions',{['fields['+type+']']:'version,state,'+rel}),type);
  const versions=rows.map(x=>versionSummary(x,rel,parent,id));
  const drafts=versions.filter(x=>x.state==='PREPARE_FOR_SUBMISSION');
  const summary={versionCount:versions.length,states:versions.map(x=>({id:x.id,state:x.state,version:x.version,parentLinkPresent:x.parentLinkPresent})),draftCount:drafts.length};
  if(drafts.length!==1)return {...summary,draftLocalizations:{status:'NOT_CHECKED',reason:'no_unique_editable_draft'}};
  const draft=drafts[0];
  return {...summary,draftLocalizations:await checked(async()=>{
   const locType=group?'subscriptionGroupLocalizations':'subscriptionLocalizations';
   const {rows}=await r.list(paged('/v1/'+type+'/'+draft.id+'/localizations',{['fields['+locType+']']:group?'name,customAppName,locale,version':'name,locale,description,version'}),locType);
   return localizationSummary(rows,group,draft.id);
  })};
 }
 async function legacy(group){
  const type=group?'subscriptionGroupLocalizations':'subscriptionLocalizations';const path=group?g:s;
  const {rows}=await r.list(paged(path+'/'+type,{['fields['+type+']']:group?'name,customAppName,locale,state':'name,locale,description,state'}),type);
  return localizationSummary(rows,group);
 }
 await Promise.all([
  record('subscriptionVersions',()=>versions(false)),record('groupVersions',()=>versions(true)),
  record('legacySubscriptionLocalizations',()=>legacy(false)),record('legacyGroupLocalizations',()=>legacy(true)),
  record('screenshot',async()=>{
   const linkage=await r.single(s+'/relationships/appStoreReviewScreenshot');
   if(linkage===null)return {relationshipPresent:false,assetRead:'NOT_CHECKED'};
   need(item(linkage,'subscriptionAppStoreReviewScreenshots'),'bad_screenshot_linkage');
   return {relationshipPresent:true,asset:await checked(async()=>{
    const x=await r.single(q(s+'/appStoreReviewScreenshot',{'fields[subscriptionAppStoreReviewScreenshots]':'assetDeliveryState,assetType,fileSize,subscription'}));
    need(item(x,'subscriptionAppStoreReviewScreenshots')&&x.id===linkage.id,'identity_screenshot_mismatch');
    need(!rid(x,'subscription')||relation(x,'subscription','subscriptions',SUB),'identity_screenshot_parent_mismatch');
    const d=x.attributes?.assetDeliveryState;
    return {idMatches:true,parentLinkPresent:!!rid(x,'subscription'),deliveryState:state(d?.state),errorCount:Array.isArray(d?.errors)?d.errors.length:null,warningCount:Array.isArray(d?.warnings)?d.warnings.length:null,assetType:state(x.attributes?.assetType),positiveFileSize:Number.isFinite(x.attributes?.fileSize)&&x.attributes.fileSize>0};
   })};
  }),
  record('planAvailability',async()=>{
   const {rows}=await r.list(paged(s+'/planAvailabilities',{'fields[subscriptionPlanAvailabilities]':'planType,availableInNewTerritories'}),'subscriptionPlanAvailabilities');
   need(rows.length<=4,'bad_plan_count');
   const plans=await Promise.all(rows.map(async p=>({planType:state(p.attributes?.planType),availableInNewTerritories:yes(p.attributes?.availableInNewTerritories),territories:await checked(async()=>{
    const {rows}=await r.list(paged('/v1/subscriptionPlanAvailabilities/'+p.id+'/availableTerritories',{'fields[territories]':'currency'}),'territories');
    const usa=rows.filter(x=>x.id==='USA');
    return {count:rows.length,usaPresent:usa.length===1,usaCurrency:usa.length===1&&/^[A-Z]{3}$/.test(usa[0].attributes?.currency)?usa[0].attributes.currency:null,usaOnly:rows.length===1&&usa.length===1};
   })})));
   return {count:plans.length,plans};
  }),
  record('usaPrices',async()=>{
   const {rows,included}=await r.list(paged(s+'/prices',{'filter[territory]':'USA',include:'territory,subscriptionPricePoint','fields[subscriptionPrices]':'startDate,preserved,planType,territory,subscriptionPricePoint','fields[subscriptionPricePoints]':'customerPrice,territory','fields[territories]':'currency'}),'subscriptionPrices');
   const usa=included.find(x=>x.type==='territories'&&x.id==='USA');
   const prices=rows.map(p=>{
    const a=p.attributes??{},point=rid(p,'subscriptionPricePoint'),pricePoint=included.find(x=>x.type==='subscriptionPricePoints'&&x.id===point?.id);
    return {planType:state(a.planType),startDate:date(a.startDate)??null,startDateKnown:date(a.startDate)!==undefined,preserved:yes(a.preserved),
     territoryMatches:relation(p,'territory','territories','USA'),pricePointTerritoryMatches:relation(pricePoint,'territory','territories','USA'),
     customerPrice:price(pricePoint?.attributes?.customerPrice),currency:usa?.attributes?.currency==='USD'?'USD':null};
   });
   const eligible=prices.filter(p=>p.planType==='UPFRONT'&&p.startDateKnown&&(p.startDate===null||p.startDate<=today)&&p.preserved===false);
   const future=prices.filter(p=>p.startDateKnown&&p.startDate!==null&&p.startDate>today);
   return {count:prices.length,asOfCentralDate:today,prices:prices.slice(0,20),rowsOmitted:Math.max(0,prices.length-20),eligibleUpfrontCount:eligible.length,futureCount:future.length,uniqueCurrentUpfrontUsd999:eligible.length===1&&eligible[0].territoryMatches&&eligible[0].pricePointTerritoryMatches&&eligible[0].currency==='USD'&&Number(eligible[0].customerPrice)===9.99};
  }),
  record('introductoryOffers',async()=>{const {rows}=await r.list(paged(s+'/introductoryOffers'),'subscriptionIntroductoryOffers');return {count:rows.length}})
 ]);
 result.outcome='DIAGNOSTIC_ONLY_NOT_A_RELEASE_PASS';return result;
}
async function main(env){
 const git=x=>execFileSync('git',['rev-parse',x],{encoding:'utf8'}).trim();
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 need(env.CM_BRANCH===BRANCH&&env.CM_COMMIT===source&&env.REVIEWED_COMMIT===source&&env.REVIEWED_TREE===tree&&env.CM_BUILD_DIR===resolve('.')&&!!env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS&&env.ACTIVATION===activation,'identity_wrong_execution_context');
 const result=await inspect(makeReader(()=>makeToken(env)),v=>console.log(JSON.stringify(v)));
 const receipt={...result,sourceCommit:source,sourceTree:tree,observedAt:new Date().toISOString()};
 mkdirSync('out',{recursive:true,mode:0o700});writeFileSync('out/redacted-metadata.json',JSON.stringify(receipt)+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({kind:'diagnostic_finished',outcome:result.outcome,sourceCommit:source,sourceTree:tree,readOnly:true,qualification:false}));
 if(result.outcome==='IDENTITY_NOT_VERIFIED')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main(process.env).catch(e=>{console.error(errorCode(e));process.exitCode=1;});
