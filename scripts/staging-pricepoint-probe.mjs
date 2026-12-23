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
const BRANCH='codex/solapath-staging-pricepoint-probe-20261223';
const activation='owner-read-only-pricepoint-5min-20261223';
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
  need(j&&Object.hasOwn(j,'data')&&!j.errors,'bad_response');return j;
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
export async function inspect(r,emit=()=>{},today=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Chicago'}).format(new Date())){
 const result={kind:'STAGING_PRICEPOINT_LINKAGE_DIAGNOSTIC',readOnly:true,qualification:false,publicDistributionAuthorized:false,app:APP,checks:{}};
 async function record(k,fn){const v=await checked(fn);result.checks[k]=v;emit({kind:k,...v});return v;}
 let GROUP,SUB,POINT;
 const identity=await record('identity',async()=>{
  let {rows}=await r.list(paged('/v1/apps/'+APP+'/subscriptionGroups',{'fields[subscriptionGroups]':'referenceName'}),'subscriptionGroups');
  const groups=rows.filter(x=>digest(x.id)===GROUP_DIGEST);
  need(groups.length===1,'identity_group_mismatch');GROUP=groups[0].id;
  ({rows}=await r.list(paged('/v1/subscriptionGroups/'+GROUP+'/subscriptions',{'fields[subscriptions]':'productId,state,subscriptionPeriod'}),'subscriptions'));
  const match=rows.filter(x=>digest(x.id)===SUB_DIGEST&&x.attributes?.productId===SKU);
  need(match.length===1&&rows.filter(x=>x.attributes?.productId===SKU).length===1,'identity_sku_mismatch');
  SUB=match[0].id;
  return {exact:true,parentState:state(match[0].attributes.state),period:state(match[0].attributes.subscriptionPeriod)};
 });
 if(identity.status!=='READ'||!identity.exact){result.outcome='IDENTITY_NOT_VERIFIED';return result;}
 const configured=await record('configuredPrice',async()=>{
  const {rows,included}=await r.list(paged('/v1/subscriptions/'+SUB+'/prices',{'filter[territory]':'USA',include:'territory,subscriptionPricePoint','fields[subscriptionPrices]':'startDate,preserved,planType,territory,subscriptionPricePoint','fields[subscriptionPricePoints]':'customerPrice,territory','fields[territories]':'currency'}),'subscriptionPrices');
  const unknown=rows.filter(p=>date(p.attributes?.startDate)===undefined||yes(p.attributes?.preserved)===null||state(p.attributes?.planType)===null);
  const eligible=rows.filter(p=>p.attributes?.planType==='UPFRONT'&&date(p.attributes?.startDate)!==undefined&&(p.attributes.startDate===null||p.attributes.startDate<=today)&&p.attributes.preserved===false);
  const summary={count:rows.length,eligibleUpfrontCount:eligible.length,unknownRowCount:unknown.length,asOfCentralDate:today};
  if(unknown.length||eligible.length!==1)return {...summary,selection:'AMBIGUOUS'};
  const row=eligible[0],rowTerritory=linkage(row,'territory','territories','USA'),pointLink=linkage(row,'subscriptionPricePoint','subscriptionPricePoints');
  const p=rid(row,'subscriptionPricePoint');
  const candidates=pointLink==='PRESENT'?included.filter(x=>x.type==='subscriptionPricePoints'&&x.id===p.id):[];
  const usa=included.filter(x=>x.type==='territories'&&x.id==='USA');
  if(pointLink==='PRESENT')POINT=p.id;
  return {...summary,selection:'UNIQUE_CURRENT_UPFRONT',rowTerritory,pointLink,pointIdDigest:POINT?digest(POINT):null,
   includedPointCount:candidates.length,includedPrice:candidates.length===1?price(candidates[0].attributes?.customerPrice):null,
   includedPointTerritory:candidates.length===1?linkage(candidates[0],'territory','territories','USA'):'UNAVAILABLE',
   rowCurrency:usa.length===1&&usa[0].attributes?.currency==='USD'?'USD':null};
 });
 if(configured.status!=='READ'||configured.selection!=='UNIQUE_CURRENT_UPFRONT'||!POINT){
  result.outcome='CONFIGURED_PRICE_POINT_UNVERIFIED';return result;
 }
 // Fetch ONLY the exact typed point linked by the configured row. Never infer ID from price or decode the opaque ID.
 const point=await record('dedicatedPricePoint',async()=>{
  const j=await r.document(q('/v1/subscriptionPricePoints/'+POINT,{include:'territory','fields[subscriptionPricePoints]':'customerPrice,territory','fields[territories]':'currency'}));
  const obj=j.data;
  const exact=item(obj,'subscriptionPricePoints')&&obj.id===POINT;
  if(!exact)return {exactPointIdMatch:false,territory:'UNVERIFIED',pointIdDigest:digest(POINT)};
  const territory=linkage(obj,'territory','territories','USA');
  const linked=rid(obj,'territory');
  const matching=Array.isArray(j.included)&&item(linked,'territories')?j.included.filter(x=>x.type==='territories'&&x.id===linked.id):[];
  const currency=matching.length===1&&/^[A-Z]{3}$/.test(matching[0].attributes?.currency)?matching[0].attributes.currency:null;
  return {exactPointIdMatch:true,pointIdDigest:digest(POINT),territory,linkedTerritoryResourceCount:matching.length,linkedCurrency:currency,
   customerPrice:price(obj.attributes?.customerPrice),price999:price(obj.attributes?.customerPrice)!==null&&Number(obj.attributes.customerPrice)===9.99};
 });
 const matched=point.status==='READ'&&point.exactPointIdMatch&&point.pointIdDigest===configured.pointIdDigest&&point.territory==='MATCHED'&&point.linkedCurrency==='USD'&&point.price999&&configured.rowTerritory==='MATCHED'&&configured.rowCurrency==='USD'&&configured.includedPointCount===1&&Number(configured.includedPrice)===9.99;
 result.outcome=matched?'EXACT_USA_PRICE_POINT_MATCHED_DIAGNOSTIC_ONLY':'EXACT_USA_PRICE_POINT_NOT_VERIFIED_DIAGNOSTIC_ONLY';
 return result;
}
async function main(env){
 const git=x=>execFileSync('git',['rev-parse',x],{encoding:'utf8'}).trim();
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 need(env.CM_BRANCH===BRANCH&&env.CM_COMMIT===source&&env.REVIEWED_COMMIT===source&&env.REVIEWED_TREE===tree&&env.CM_BUILD_DIR===resolve('.')&&!!env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS&&env.ACTIVATION===activation,'identity_wrong_execution_context');
 const result=await inspect(makeReader(()=>makeToken(env)),v=>console.log(JSON.stringify(v)));
 const receipt={...result,sourceCommit:source,sourceTree:tree,observedAt:new Date().toISOString()};
 mkdirSync('out',{recursive:true,mode:0o700});writeFileSync('out/redacted-pricepoint.json',JSON.stringify(receipt)+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({kind:'diagnostic_finished',outcome:result.outcome,sourceCommit:source,sourceTree:tree,readOnly:true,qualification:false}));
 if(result.outcome==='IDENTITY_NOT_VERIFIED')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main(process.env).catch(e=>{console.error(errorCode(e));process.exitCode=1;});
