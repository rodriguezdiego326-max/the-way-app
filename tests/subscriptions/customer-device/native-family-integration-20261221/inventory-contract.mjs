// Pure read-only SKU discovery; all paths derive from the exact app or returned opaque IDs.
import {createHash} from 'node:crypto';
const APP='6845691284',SKU='com.rfgforge.solapath.staging.family.monthly';
const need=(x,e)=>{if(!x)throw Error(e);};
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9-]{1,64}$/.test(x);
export const skuRoot='/v1/apps/'+APP+'/subscriptionGroups?limit=200';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export async function inspectSku(read,observe=()=>{}){
 const groups=await read(skuRoot);
 need(Array.isArray(groups)&&groups.length>=1&&groups.length<=8&&groups.every(x=>x?.type==='subscriptionGroups'&&opaque(x.id))&&new Set(groups.map(x=>x.id)).size===groups.length,'invalid_subscription_groups');
 const rows=[];
 for(const g of groups){
  const list=await read('/v1/subscriptionGroups/'+g.id+'/subscriptions?limit=200');
  need(Array.isArray(list)&&list.every(x=>x?.type==='subscriptions'&&opaque(x.id))&&new Set(list.map(x=>x.id)).size===list.length,'invalid_subscription_rows');
  rows.push(...list.map(x=>({group:g.id,record:x})));
 }
 const matches=rows.filter(x=>x.record.attributes?.productId===SKU);
 need(matches.length===1,'exact_staging_sku_unavailable');
 const {group,record}=matches[0],a=record.attributes;
 // Emit only bounded, non-secret diagnostics before refusing a mismatched SKU.
 // Missing/null values are retained as unknown, never assumed to be false.
 const enumValue=v=>typeof v==='string'&&/^[A-Z][A-Z_]{0,47}$/.test(v)?v:null;
 observe({kind:'exact_staging_sku_observed',productMatches:true,
  subscriptionPeriod:enumValue(a.subscriptionPeriod),state:enumValue(a.state),
  familySharable:typeof a.familySharable==='boolean'?a.familySharable:null,
  periodMatches:a.subscriptionPeriod==='ONE_MONTH',stateMatches:['READY_TO_SUBMIT','APPROVED','WAITING_FOR_REVIEW','IN_REVIEW'].includes(a.state),
  sharingMatches:a.familySharable===false});
 need(a.subscriptionPeriod==='ONE_MONTH'&&a.familySharable===false&&['READY_TO_SUBMIT','APPROVED','WAITING_FOR_REVIEW','IN_REVIEW'].includes(a.state),'staging_sku_not_standard_monthly');
 const offers=await read('/v1/subscriptions/'+record.id+'/introductoryOffers?limit=200');
 observe({kind:'staging_intro_offers_observed',count:Array.isArray(offers)?offers.length:null});
 need(Array.isArray(offers)&&offers.length===0,'staging_intro_offer_present');
 return {sku:SKU,group,subscriptionId:record.id,period:a.subscriptionPeriod,state:a.state,familySharable:false,introOfferCount:0,skuDigest:digest({group,id:record.id,sku:SKU,period:a.subscriptionPeriod,state:a.state,familySharable:false,introOfferCount:0})};
}
export function combineInventory(owner,sku){
 need(owner?.status==='STAGING_OWNER_READ_ONLY_PREFLIGHT'&&owner.app===APP&&owner.bundle==='com.rfgforge.solapath.staging'&&owner.ownerCount===1&&owner.automaticDistribution===false&&owner.readOnly===true&&owner.upload===false&&owner.assignment===false&&Number.isSafeInteger(owner.highest)&&owner.highest>=365&&owner.proposedBuild===owner.highest+1&&/^[0-9a-f]{64}$/.test(owner.inventoryDigest),'owner_inventory_not_ready');
 need(sku?.sku===SKU&&sku.introOfferCount===0&&sku.familySharable===false&&/^[a-f0-9]{64}$/.test(sku.skuDigest),'invalid_sku_receipt');
 return {...owner,sku,combinedDigest:digest({owner:owner.inventoryDigest,sku:sku.skuDigest}),status:'FRESH_STAGING_SANDBOX_READ_ONLY_INVENTORY'};
}
