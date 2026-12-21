// Review-only client; do not import into normal membership/Ask or register a
// StoreKit plugin in Build 365. Requires dedicated, signed Staging bridge.
import {PROJECT,ROUTE,BUNDLE,PRODUCT,UUID,validDiagnostic} from './handler.mjs';
const id=x=>typeof x==='string'&&/^\d{1,30}$/.test(x);
const proof=x=>x&&id(x.transactionId)&&typeof x.signedTransaction==='string'&&x.signedTransaction.length<=65536&&/^[\w-]+\.[\w-]+\.[\w-]+$/.test(x.signedTransaction);
const closed=()=>{throw Error('sandbox_qualification_unavailable');};
export function sandboxDeviceClient({binding,getSession,native,anonKey,fetchImpl,now=Date.now}){
 const b=Object.freeze({...binding});
 if(b.project!==PROJECT||b.bundle!==BUNDLE||b.product!==PRODUCT||!UUID.test(b.run)||!UUID.test(b.owner)||!UUID.test(b.adult)||b.owner===b.adult||
 !Number.isSafeInteger(b.build)||b.build<=365||!Number.isFinite(b.expiresAt)||b.expiresAt<=now()||b.expiresAt>now()+7200000||
 !Number.isFinite(b.checkoutOpensAt)||!Number.isFinite(b.checkoutClosesAt)||b.checkoutClosesAt<=b.checkoutOpensAt||b.checkoutClosesAt>b.expiresAt||b.checkoutClosesAt-b.checkoutOpensAt>600000||
 typeof anonKey!=='string'||!anonKey||typeof fetchImpl!=='function'||typeof getSession!=='function'||!native)closed();
 let checkoutAttempted=false,busy=false;
 async function snapshot(){
  if(now()>=b.expiresAt)closed();
  const s=await getSession(),account=s?.user?.id,token=s?.access_token;
  if(![b.owner,b.adult].includes(account)||typeof token!=='string'||!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))closed();
  return {account,token};
 }
 async function same(s){const current=await snapshot();if(s.account!==current.account||s.token!==current.token)closed();}
 async function send(s,action,record){
  await same(s);
  const res=await fetchImpl(PROJECT+ROUTE,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
   signal:AbortSignal.timeout(12000),headers:{'content-type':'application/json',authorization:'Bearer '+s.token,apikey:anonKey},
   body:JSON.stringify(record?{action,signedTransaction:record.signedTransaction}:{action})});
  if(!res.ok||res.redirected)closed();
  const value=await res.json();
  if(!validDiagnostic(value,action,record?{transaction:record.transactionId}:null,now()))closed();
  await same(s);return Object.freeze({...value});
 }
 async function run(fn){if(busy)closed();busy=true;try{return await fn(await snapshot());}finally{busy=false;}}
 async function owner(s){if(s.account!==b.owner)closed();await same(s);}
 async function claim(s,r){
  if(!proof(r))closed();
  const value=await send(s,'claim',r);
  await same(s);await native.finish({transactionId:r.transactionId,run:b.run,account:s.account,build:b.build});
  await same(s);return value;
 }
 const checkoutLive=()=>{if(now()<b.checkoutOpensAt||now()>=b.checkoutClosesAt)closed();};
 const options=s=>({run:b.run,account:s.account,build:b.build,productId:PRODUCT,checkoutOpensAt:b.checkoutOpensAt,checkoutClosesAt:b.checkoutClosesAt});
 const quoteOK=q=>q&&q.productId===PRODUCT&&q.environment==='Sandbox'&&typeof q.displayPrice==='string'&&q.displayPrice.length>0&&q.displayPrice.length<=80&&q.introOffer===false;
 return Object.freeze({
  status:()=>run(s=>send(s,'status')),
  invite:()=>run(async s=>{await owner(s);return send(s,'invite');}),
  accept:()=>run(s=>s.account===b.adult?send(s,'accept'):closed()),
  revoke:()=>run(async s=>{await owner(s);return send(s,'revoke');}),
  quote:()=>run(async s=>{await owner(s);checkoutLive();const status=await send(s,'status');if(!status.checkoutEnabled||checkoutAttempted)closed();const q=await native.quote(options(s));await same(s);if(!quoteOK(q))closed();return Object.freeze({...q});}),
  purchase:approved=>run(async s=>{
   await owner(s);checkoutLive();if(checkoutAttempted||!quoteOK(approved))closed();
   const current=await native.quote(options(s));await same(s);
   if(!quoteOK(current)||current.displayPrice!==approved.displayPrice)closed();
   checkoutLive();checkoutAttempted=true; // no retry, including timeout acquiring lease
   const leased=await send(s,'begin_checkout');if(!leased.checkoutAuthorized)closed();
   await same(s);checkoutLive();const r=await native.purchase({...options(s),displayPrice:current.displayPrice,checkoutAuthorized:true});
   await same(s);if(!proof(r))closed();return claim(s,r);
  }),
  // Only explicit user-triggered restore. No automatic Apple interaction from status.
  restore:()=>run(async s=>{
   await owner(s);const records=await native.restore(options(s));await same(s);
   if(!Array.isArray(records)||records.length>6||records.some(r=>!proof(r))||new Set(records.map(r=>r.transactionId)).size!==records.length)closed();
   const results=[];for(const r of records)results.push(await claim(s,r));return Object.freeze(results);
  })
 });
}
