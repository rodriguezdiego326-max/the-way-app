// REVIEW-ONLY pure gate: no CLI, secrets or network. A future manual runner must
// obtain an independent live-host readback and repeat the Apple GET inventory.
// It cannot treat a caller-authored JSON assertion as actual runtime evidence.
import {createHash} from 'node:crypto';
const branch='codex/solapath-native-family-qualification-20261221';
const app='6845691284',bundle='com.rfgforge.solapath.staging',project='axlfbhiedcrefyffmfvs';
const sku='com.rfgforge.solapath.staging.family.monthly';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const git=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
const need=(x,e)=>{if(!x)throw Error(e)};
export const digest=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
export function checkInventory(receipt,approved,observed,now){
 need(receipt?.status==='FRESH_STAGING_SANDBOX_READ_ONLY_INVENTORY'&&receipt.app===app&&receipt.bundle===bundle&&receipt.ownerCount===1&&receipt.automaticDistribution===false&&receipt.readOnly===true&&receipt.upload===false&&receipt.assignment===false&&receipt.marketingVersion==='0.3.1','invalid_owner_inventory');
 need(Number.isSafeInteger(receipt.highest)&&receipt.highest>=365&&receipt.proposedBuild===receipt.highest+1&&receipt.proposedBuild<=999999999&&uuid(receipt.priorBuild)&&uuid(receipt.group)&&git(receipt.sourceCommit)&&git(receipt.sourceTree),'invalid_build_inventory');
 const p=receipt.sku;
 const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9-]{1,64}$/.test(x);
 function validSku(x){
  return x?.sku===sku&&opaque(x.group)&&opaque(x.subscriptionId)&&x.period==='ONE_MONTH'&&x.familySharable===false&&x.introOfferCount===0&&['READY_TO_SUBMIT','APPROVED','WAITING_FOR_REVIEW','IN_REVIEW'].includes(x.state)&&x.skuDigest===digest({group:x.group,id:x.subscriptionId,sku:x.sku,period:x.period,state:x.state,familySharable:false,introOfferCount:0});
 }
 need(validSku(p)&&hex(receipt.inventoryDigest)&&receipt.combinedDigest===digest({owner:receipt.inventoryDigest,sku:p.skuDigest}),'invalid_standard_sku_inventory');
 need(hex(approved)&&receipt.combinedDigest===approved&&observed?.combinedDigest===approved&&observed.inventoryDigest===receipt.inventoryDigest&&observed.proposedBuild===receipt.proposedBuild&&observed.priorBuild===receipt.priorBuild&&validSku(observed.sku)&&observed.sku.skuDigest===p.skuDigest,'apple_inventory_drift');
 for(const field of ['status','app','bundle','group','ownerCount','automaticDistribution','readOnly','upload','assignment','marketingVersion','highest'])
  need(observed[field]===receipt[field],'apple_inventory_drift');
 const t=Date.parse(receipt.observedAt);need(Number.isFinite(t)&&t<=now&&now-t<=30*60000,'stale_independent_inventory');
}
export function checkBinding(v,now){
 need(exact(v,['runId','ownerId','adultId','build','expiresAt','publicKey'])&&[v.runId,v.ownerId,v.adultId].every(uuid)&&new Set([v.runId,v.ownerId,v.adultId]).size===3,'invalid_native_binding');
 need(typeof v.build==='string'&&/^[1-9][0-9]{0,8}$/.test(v.build)&&Number(v.build)>365&&typeof v.publicKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(v.publicKey),'invalid_native_manifest');
 const expiry=Date.parse(v.expiresAt);need(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v.expiresAt)&&expiry>now&&expiry<=now+86400000,'invalid_binary_expiry');return expiry;
}
export function checkHost(v,host,now,source,tree,approvedHostDigest){
 const binaryExpiry=checkBinding(v,now);
 need(exact(host,['status','sourceCommit','sourceTree','project','runId','manifestDigest','ownerId','adultId','reviewerId','observedAt','issuedAt','expiresAt','phase','device','notification','releaseEnabled','purchaseBindingEnabled','featureEnabled','graceEnabled','checkoutWindows','receiptCount','notificationCount','reviews','cleanupOwnerVerified'])&&hex(approvedHostDigest)&&digest(host)===approvedHostDigest,'unreviewed_host_receipt');
 need(host.status==='STAGING_NATIVE_FAMILY_HOST_PREPARED'&&host.sourceCommit===source&&host.sourceTree===tree&&host.project===project&&host.runId===v.runId&&host.manifestDigest===digest(v)&&host.ownerId===v.ownerId&&host.adultId===v.adultId&&uuid(host.reviewerId)&&new Set([host.reviewerId,v.ownerId,v.adultId,v.runId]).size===4,'wrong_host_scope');
 need([host.observedAt,host.issuedAt,host.expiresAt].every(Number.isSafeInteger)&&host.issuedAt<=host.observedAt&&host.observedAt<=now&&now-host.observedAt<=10*60000&&host.expiresAt<=binaryExpiry&&host.expiresAt-host.issuedAt<=7200000&&host.expiresAt-now>=35*60000,'stale_or_short_host_scope');
 need(host.phase==='prepared'&&host.releaseEnabled===false&&host.purchaseBindingEnabled===false&&host.featureEnabled===false&&host.graceEnabled===false&&host.checkoutWindows===0&&host.receiptCount===0&&host.notificationCount===0&&host.cleanupOwnerVerified===true,'host_not_closed_checkout');
 need(exact(host.reviews,['owner','adult','independentAAL2','actualSignedSessions'])&&host.reviews.owner===true&&host.reviews.adult===true&&host.reviews.independentAAL2===true&&host.reviews.actualSignedSessions===true,'missing_signed_independent_reviews');
 const route=(r,slug,jwt)=>exact(r,['slug','sourceSha256','version','verifyJwt','runtimeVerified','closedScopeDenied'])&&r.slug===slug&&hex(r.sourceSha256)&&Number.isSafeInteger(r.version)&&r.version>0&&r.verifyJwt===jwt&&r.runtimeVerified===true&&r.closedScopeDenied===true;
 need(route(host.device,'sandbox-family-device-qualification',true)&&route(host.notification,'sandbox-family-device-notifications',false),'unverified_dedicated_routes');
 return host.expiresAt;
}
export function validateActivation({env,source,tree,manifest,host,inventory,freshInventory,now=Date.now()}){
 need(git(source)&&git(tree)&&env.CM_BRANCH===branch&&env.CM_COMMIT===source&&env.NATIVE_REVIEWED_COMMIT===source&&env.NATIVE_REVIEWED_TREE===tree&&env.CM_BUILD_ID&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS,'wrong_reviewed_manual_context');
 need(env.NATIVE_SIGN_ACTIVATION==='owner-native-family-one-attempt-25min'&&hex(env.NATIVE_MANIFEST_DIGEST)&&digest(manifest)===env.NATIVE_MANIFEST_DIGEST,'missing_separate_signed_authorization');
 checkInventory(inventory,env.NATIVE_INVENTORY_DIGEST,freshInventory,now);
 need(Number(manifest.build)===inventory.proposedBuild,'manifest_build_not_allocated');
 const expires=checkHost(manifest,host,now,source,tree,env.NATIVE_HOST_DIGEST);
 return {source,tree,build:inventory.proposedBuild,deadline:now+24*60000,hostExpiresAt:expires,manifestDigest:digest(manifest),inventoryDigest:inventory.combinedDigest,hostDigest:digest(host),upload:false};
}
