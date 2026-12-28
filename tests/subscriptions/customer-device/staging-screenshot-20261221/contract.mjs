// Narrow, isolated exception for this read-only screenshot app, NOT the purchase gate.
import {createHash} from 'node:crypto';
import {APP,BUNDLE,GROUP} from '../../../sermon-normal-app-delivery/owner.mjs';
import {verifySameInventory} from '../signing/apple-owner-preflight.mjs';
export const SKU='com.rfgforge.solapath.staging.family.monthly';
export const paths={groups:'/v1/apps/'+APP+'/subscriptionGroups?limit=200',products:'/v1/subscriptionGroups/22716149/subscriptions?limit=200',offers:'/v1/subscriptions/6848367423/introductoryOffers?limit=200'};
export const need=(x,e)=>{if(!x)throw Error(e)};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export const branch='codex/solapath-staging-storekit-367-20261228';
export const activation='owner-staging-storekit-367-one-attempt-25min';
export const BUILD=367, PRIOR_BUILD=366;
export const PRIOR_ID='ea06a9d6-d4dd-4ead-9436-d3da7aaf11c8';
export function checkContext(env,source,tree,root){
 need(env.CM_BRANCH===branch&&env.CM_COMMIT===source&&env.SCREENSHOT_COMMIT===source&&env.SCREENSHOT_TREE===tree&&env.CM_BUILD_DIR===root&&env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS&&env.SCREENSHOT_ACTIVATION===activation,'wrong_screenshot_context');
}
export function checkOwner(owner){
 need(owner.status==='STAGING_OWNER_READ_ONLY_PREFLIGHT'&&owner.app===APP&&owner.bundle===BUNDLE&&owner.group===GROUP&&owner.ownerCount===1&&owner.automaticDistribution===false&&owner.marketingVersion==='0.3.1'&&owner.highest===PRIOR_BUILD&&owner.proposedBuild===BUILD&&owner.priorBuild===PRIOR_ID&&owner.readOnly===true&&owner.upload===false&&owner.assignment===false&&/^[a-f0-9]{64}$/.test(owner.inventoryDigest),'wrong_screenshot_owner_inventory');
}
export async function inspectScreenshotSku(read){
 const groups=await read(paths.groups);
 need(Array.isArray(groups)&&groups.length===1&&groups[0].id==='22716149'&&groups[0].type==='subscriptionGroups','unexpected_staging_subscription_groups');
 const rows=await read(paths.products);
 need(Array.isArray(rows)&&rows.length===1&&rows[0].id==='6848367423'&&rows[0].type==='subscriptions','unexpected_staging_subscription_products');
 const a=rows[0].attributes;
 need(a.productId===SKU&&a.subscriptionPeriod==='ONE_MONTH'&&a.familySharable===false&&a.state==='MISSING_METADATA','screenshot_exception_not_applicable');
 const offers=await read(paths.offers);
 need(Array.isArray(offers)&&offers.length===0,'staging_intro_offer_present');
 return {sku:SKU,id:rows[0].id,group:groups[0].id,period:a.subscriptionPeriod,state:a.state,familySharable:false,introOfferCount:0};
}
export function receipt(owner,sku,source,tree){
 checkOwner(owner);
 need(sku?.sku===SKU&&sku.id==='6848367423'&&sku.group==='22716149'&&sku.state==='MISSING_METADATA'&&sku.period==='ONE_MONTH'&&sku.familySharable===false&&sku.introOfferCount===0,'wrong_screenshot_sku_receipt');
 return {...owner,sourceCommit:source,sourceTree:tree,sku,skuDigest:digest(sku),purpose:'SCREENSHOT_ONLY',observedAt:Date.now()};
}
export function verifyScreenshotUpload(before,after,signed,ipaSha,source){
 checkOwner(before);checkOwner(after);verifySameInventory(before,after);
 need(before.purpose==='SCREENSHOT_ONLY'&&after.purpose===before.purpose&&after.skuDigest===before.skuDigest&&before.skuDigest===digest(before.sku)&&before.sourceCommit===source&&after.sourceTree===before.sourceTree,'screenshot_metadata_drift');
 need(signed.status==='LOCAL_SIGNED_STAGING_SCREENSHOT_ONLY'&&signed.sourceCommit===source&&signed.sourceTree===before.sourceTree&&signed.bundle===BUNDLE&&signed.buildNumber===BUILD&&signed.signedInternalOnly===true&&signed.signedResourcesMatchUnsigned===true&&signed.noCommerce===true&&signed.upload===false&&signed.assignment===false&&signed.physicalQualified===false&&/^[a-f0-9]{64}$/.test(ipaSha)&&signed.ipaSha256===ipaSha,'unsigned_or_wrong_screenshot_candidate');
 return {source,buildNumber:BUILD,ipaSha256:ipaSha,inventoryDigest:before.inventoryDigest,oneAttempt:true,purpose:'SCREENSHOT_ONLY'};
}
