// Deliberately fail closed unless a separately reviewed live host receipt and
// independently read Apple inventory have been bound to this exact commit.
import {digest,verifyBinding} from './fixture-binding.mjs';
export const branch='codex/solapath-customer-device-startup-365-review';
export const workflow='solapath-staging-customer-owner-unified';
export const activation='owner-only-staging-365-one-attempt-25min';
const origin='axlfbhiedcrefyffmfvs',marker='customer-device-qualification-v1';
const routes=['delete-account','memory-retrieval','the-way-intelligence'];
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===[...keys].sort().join(',');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha40=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const need=(ok,why)=>{if(!ok)throw Error(why)};
export function routeScope(binding,identities,route){
 return {project:origin,route,marker,issuedAt:binding.issuedAt,expiresAt:binding.expiresAt,
  fixtures:[...identities].sort((a,b)=>a.email.localeCompare(b.email)).map(({id,email,createdAt})=>({id,email,createdAt})),releaseEnabled:false,providerCalls:0,familyMutations:false};
}
export function validateHostReceipt(binding,receipt,receiptSha,now){
 need(exact(receipt,['status','source','project','bindingSha256','configurationSha256','observedAt','expiresAt','fixtures','families','routes','releaseEnabled','purchaseWindows','pendingAuth','closureLeases','providerCalls','familyMutations','cleanupOwnerVerified']),'unexpected_host_receipt_fields');
 need(hex(receiptSha)&&digest(receipt)===receiptSha&&receipt.status==='STAGING_CUSTOMER_FIXTURE_HOST_READBACK'&&receipt.source===binding.source&&receipt.project===origin&&receipt.bindingSha256===digest(binding)&&receipt.configurationSha256===binding.configurationSha256,'host_receipt_scope_mismatch');
 need(Number.isSafeInteger(receipt.observedAt)&&receipt.observedAt>=binding.issuedAt&&receipt.observedAt<=now&&now-receipt.observedAt<=10*60*1000&&receipt.expiresAt===binding.expiresAt&&receipt.expiresAt-binding.issuedAt<=2*60*60*1000&&receipt.expiresAt-now>=30*60*1000,'host_receipt_stale');
 need(receipt.releaseEnabled===false&&receipt.purchaseWindows===0&&receipt.pendingAuth===0&&receipt.closureLeases===0&&receipt.providerCalls===0&&receipt.familyMutations===false&&receipt.cleanupOwnerVerified===true,'host_release_control_mismatch');
 const expected=binding.configuration.fixtures, f=receipt.fixtures;
 need(Array.isArray(f)&&f.length===2&&Object.keys(expected).length===2&&new Set(f.map(r=>r.id)).size===f.length&&new Set(f.map(r=>r.email)).size===f.length,'fixture_identity_count');
 for(const row of f)need(exact(row,['id','email','createdAt','authVerified','profileVerified','marker'])&&expected[row.email]===row.id&&row.marker===marker&&row.authVerified===true&&row.profileVerified===true&&Number.isSafeInteger(row.createdAt)&&row.createdAt<=binding.issuedAt&&binding.issuedAt-row.createdAt<=24*60*60*1000,'fixture_identity_mismatch');
 need(Object.keys(binding.configuration.families).length===1&&digest(receipt.families)===digest(binding.configuration.families)&&Object.values(receipt.families)[0].length===2&&f.every(x=>Object.values(receipt.families)[0].includes(x.id)),'fixture_household_mismatch');
 const rows=receipt.routes;
 need(Array.isArray(rows)&&rows.length===routes.length&&rows.map(r=>r.name).sort().join(',')===routes.join(','),'route_inventory_mismatch');
 for(const row of rows)need(exact(row,['name','version','verifyJwt','handlerSha256','scopeSha256','ready'])&&Number.isSafeInteger(row.version)&&row.version>0&&row.verifyJwt===true&&hex(row.handlerSha256)&&row.scopeSha256===digest(routeScope(binding,f,row.name))&&row.ready===true,'route_scope_mismatch');
 return {expiresAt:receipt.expiresAt,fixtureCount:f.length,routeCount:rows.length,receiptSha};
}
export function validateActivation({env,source,tree,binding,receipt,key,now=Date.now()}){
 need(env.CM_BRANCH===branch&&env.CM_COMMIT===source&&env.CUSTOMER_REVIEWED_COMMIT===source&&env.CUSTOMER_REVIEWED_TREE===tree&&sha40(source)&&sha40(tree)&&typeof env.CM_BUILD_ID==='string'&&env.CM_BUILD_ID.length>0&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS,'wrong_manual_build_context');
 need(env.CUSTOMER_DEVICE_ACTIVATION===activation&&hex(env.CUSTOMER_APPLE_INVENTORY_DIGEST)&&hex(env.CUSTOMER_FIXTURE_BINDING_SHA256)&&digest(binding)===env.CUSTOMER_FIXTURE_BINDING_SHA256,'unreviewed_activation');
 verifyBinding(binding,key,{source,now});
 return validateHostReceipt(binding,receipt,env.CUSTOMER_HOST_RECEIPT_SHA256,now);
}
