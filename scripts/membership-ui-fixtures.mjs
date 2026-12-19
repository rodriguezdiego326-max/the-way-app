// Shared fixtures for the DOM and browser layout tests only.
import {transform} from 'esbuild';
import {readFileSync} from 'node:fs';
// Keep the customer trial rules real while replacing the device catalog.
const statusSource=readFileSync('src/lib/appleSubscriptions.ts','utf8')
 .match(/export function appleTrialStatus\([\s\S]*?\n\}/)?.[0];
if(!statusSource)throw Error('trial status helper missing');
const trialStatus=(await transform(statusSource,{loader:'ts'})).code;
export const fixtures={
 '@/lib/privacyConfig':(await transform(readFileSync('src/lib/privacyConfig.ts','utf8'),{loader:'ts'})).code,
 '@/lib/i18n':`export const useLanguage=()=>({language:globalThis.__membership.language});`,
 '@/lib/supabase':`export const supabase={rpc:()=>({abortSignal:()=>Promise.resolve(globalThis.__membership.error?{error:true}:{data:globalThis.__membership.access})})};`,
 '@/lib/appleSubscriptions':`export async function recheckMembershipQuote(p){
  const f=globalThis.__membership;
  f.quoteId=p.id;
  if(f.quoteWait)await f.quoteWait;
  if(f.quoteError)throw Error(f.quoteError);
  return 'quote-owner';
 };export function appleDiagnostic(){return ''};${trialStatus};export async function loadMembershipProducts(){globalThis.__membership.catalogs=(globalThis.__membership.catalogs??0)+1;if(globalThis.__membership.error)throw Error('offline');return ['plus','family'].flatMap(p=>['monthly','annual'].map(i=>({id:'com.rfgforge.solapath.'+p+'.'+i,price:i==='monthly'?'$5.99':'$49.99',eligibleForIntro:p==='family'&&!!globalThis.__membership.trial,...(p==='family'&&globalThis.__membership.trial?{introOfferPresent:true,introOfferIsFreeTrial:true,trialUnit:'week',trialValue:1,trialPeriodCount:globalThis.__membership.periods}:{}),...(p==="family"?globalThis.__membership.paid:{})})));}`,
 '@/lib/customerAppleSubscriptions':`export function onCustomerBillingRefresh(cb){const f=globalThis.__membership;f.update=cb;return ()=>{delete f.update}}
  export async function loadCustomerBillingStatus(){
   const f=globalThis.__membership;
   f.statusCalls=(f.statusCalls??0)+1;
   if(f.delayedStatus)return f.delayedStatus;
   if(!f.billing.enabled)return f.billing;
   const r=f.savedReview;
   if(r&&r.target===f.billing.plan&&(r.changingTier||r.outcome==='verified'))delete f.savedReview;
   return {dailyAsk:{free:1,personal_plus:17,family:29},...f.billing,review:f.savedReview};
  }
  export async function dismissCheckoutReview(id){
   const f=globalThis.__membership;
   if(id!==f.savedReview?.id||f.clearFails)throw Error('stale');
   delete f.savedReview;
  }
  export async function purchaseCustomerMembership(id,limits,owner,current,shown,access){
   if(owner!=='quote-owner'||id!==globalThis.__membership.quoteId)throw Error('account_changed');
   const f=globalThis.__membership;
   if(f.queueWait)await f.queueWait;
   if(!current())throw Error('quote_unavailable');
   if(f.accessChange){
    f.seenAccess=access;
    f.billing=f.accessChange;delete f.accessChange;
    throw Error(f.missingBalance?'checkout_balance_unconfirmed':'checkout_access_changed');
   }
   f.purchases.push(id);f.shown=limits;
   if(f.outcome==='changed'){f.billing.dailyAsk={...limits,family:31};throw Error('checkout_terms_changed')}
   const target=id.includes('.family.')?'family':'personal_plus';
   const outcome=f.outcome??'verified';
   if(outcome==='preflight')throw Error('checkout_not_started');
   if(outcome==='interrupted')throw Error('checkout_interrupted');
   if(outcome==='paused'){f.billing.checkoutEnabled=false;throw Error('checkout_paused')}
   if(outcome!=='cancelled')f.savedReview={id:'attempt',target,changingTier:f.billing.plan!==target,outcome:outcome==='error'?'unconfirmed':outcome};
   if(outcome==='error')throw Error('private fixture');
   return outcome;
  };export async function restoreCustomerMembership(sync){
   const f=globalThis.__membership;
   if(sync===true){f.restores++;if(f.syncFails)throw Error('private StoreKit text')}
   else if(sync===false){f.checks++;if(f.checkFails)throw Error('private receipt text')}
   else throw Error('unexpected recovery action');
   return f.recoveryResult??{verified:1,unresolved:0};
 }`,

 '@capacitor/core':`export const Capacitor={getPlatform:()=> 'ios'};export const registerPlugin=()=>({});`,
 '@capacitor/browser':`export const Browser={open:async({url})=>{if(globalThis.__membership.failedLink===url)throw Error('private navigation error');globalThis.__membership.links.push(url)}};`,
};
