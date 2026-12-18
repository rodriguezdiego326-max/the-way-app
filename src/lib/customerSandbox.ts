// Internal customer-bundle Sandbox build only. Never export a paid-access decision.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase, publicKey } from './customerSandboxSession';
import type { AppleProduct } from './appleSubscriptions';

type Proof = { transactionId:string; productId:string; signedTransaction:string };
type Native = {
  addListener(event:'transactionsChanged',notify:()=>void):Promise<{remove:()=>Promise<void>}>;
  customerFamilyRefund(input:{accountToken:string;transactionId:string;expiresMs:string}):Promise<{status:string}>;
  customerFamilyStatus(): Promise<{enabled:boolean}>;
  checkSandbox(): Promise<{environment:string}>;
  products(): Promise<{products:AppleProduct[]}>;
  purchase(input:{accountToken:string;productId:string;mode:'standard';customerFamilyTest?:true}): Promise<{
    status:string;transactionId?:string;signedTransaction?:string;
  }>;
  transactions(input:{accountToken:string;refundOnly?:true}): Promise<{proofs:Proof[]}>;
  restore(input:{accountToken:string}): Promise<{proofs:Proof[]}>;
  finish(input:{accountToken:string;productId:string;transactionId:string}): Promise<void>;
};
const native=registerPlugin<Native>('AppleSubscriptions');
const purchaseStages=['purchase_product_lookup','purchase_scene_checkout','purchase_scene','purchase_verification','purchase_checkout'] as const;
type Step=typeof purchaseStages[number]|'purchase_unknown'|'inactive_period'|'purchase_claim'|'sandbox_check'|'sandbox_refresh'|'transactions'|'restore'|'restore_cancelled';

// Only expose a known operation and a bounded StoreKit error number on the device.
// Never pass the native message, receipt, account, or arbitrary domain to the UI.
class SandboxStepError extends Error {
  constructor(readonly step:Step,readonly detail:string){
    super('sandbox_step_failed');
  }
}
function stepError(step:Step,error:unknown){
  const code=(error as {code?:unknown}|null)?.code;
  if(typeof code!=='string'||code.length>256)return new SandboxStepError(step,'');
  if(step==='sandbox_check'&&code.startsWith('apple_sandbox_refresh_'))step='sandbox_refresh';
  const known=code.startsWith('apple_'+step+'_') &&
    code.match(/:(SKInternalErrorDomain|SKErrorDomain):(-?\d{1,5})(?=:|$)/);
  // The bridge maps StoreKitError.userCancelled to this reason. A prompt or
  // an internal error number by itself says nothing about the user's choice.
  if(step==='restore' && /^apple_restore_cancelled:[A-Za-z0-9._]{1,80}:-?\d{1,19}(?::[A-Za-z0-9._]{1,80}:-?\d{1,19})?$/.test(code)){
    step='restore_cancelled';
  }
  return new SandboxStepError(step,known?' ('+known[1]+':'+known[2]+')':'');
}
function purchaseError(error:unknown){
  const e=error as {code?:unknown;message?:unknown}|null;
  const code=e?.code;
  if(typeof code!=='string'||code.length>256)return new SandboxStepError('purchase_unknown','');
  const stage=purchaseStages.find(key=>code.startsWith('apple_'+key+'_'));
  if(stage==='purchase_verification' && e?.message==='inactive_family_transaction')
    return new SandboxStepError('inactive_period','');
  return stage?stepError(stage,error):new SandboxStepError('purchase_unknown','');
}
export function sandboxStepNotice(error:unknown,es:boolean):string|null{
  if(!(error instanceof SandboxStepError))return null;
  const labels={
    purchase_product_lookup:['Apple product lookup failed.','No se pudo consultar el producto de Apple.'],
    purchase_scene:['The app could not prepare the purchase sheet.','La app no pudo preparar la pantalla de compra.'],
    purchase_scene_checkout:['StoreKit could not complete checkout.','StoreKit no pudo completar la compra.'],
    purchase_checkout:['Checkout could not proceed.','No se pudo continuar con la compra.'],
    purchase_verification:['The device could not verify this purchase.','El dispositivo no pudo verificar esta compra.'],
    inactive_period:['Apple returned an inactive Family transaction. No new purchase confirmed.','Apple devolvió una transacción familiar inactiva. No se confirmó una compra nueva.'],
    purchase_unknown:['Purchase result unavailable. Check receipts before trying again.','Resultado de compra no disponible. Verifica los recibos antes de volver a intentarlo.'],
    purchase_claim:['Purchase receipt not confirmed by the server. Verify receipts before trying again.','El servidor no confirmó el recibo de compra. Verifica los recibos antes de volver a intentarlo.'],
    sandbox_check:['Could not confirm Apple Sandbox.','No se pudo confirmar el entorno de pruebas de Apple.'],
    sandbox_refresh:['Apple app receipt refresh failed.','No se pudo actualizar el recibo de la app de Apple.'],
    transactions:['Could not read Apple receipts.','No se pudieron leer los recibos de Apple.'],
    restore_cancelled:['Apple restore canceled.','Se canceló la restauración de Apple.'],
    restore:['Apple restore failed.','No se pudieron restaurar las compras de Apple.'],
  };
  return labels[error.step][es?1:0]+error.detail;
}
// StoreKit can return the same products in a different order on reload.
const catalogOrder = [
  'com.rfgforge.solapath.family.monthly',
  'com.rfgforge.solapath.family.annual',
  'com.rfgforge.solapath.plus.monthly',
  'com.rfgforge.solapath.plus.annual',
];
const familyOnly=import.meta.env.VITE_CUSTOMER_FAMILY_TEST==='362';
const familyMonthly='com.rfgforge.solapath.family.monthly';
const product=(id:unknown):id is string=>typeof id==='string' && catalogOrder.includes(id);
const owner='38bd8279-0a13-462b-9563-45d5c830ea5d';
const url='https://axlfbhiedcrefyffmfvs.supabase.co';
const endpoint='apple-customer-sandbox';
export type SandboxStatus={
  sandboxPlan:'free'|'personal_plus'|'family';
  checkoutEnabled:boolean;
  expiresAt:string|null;
  evaluatedAt:string;
};
async function session() {
  if(import.meta.env.MODE!=='customer-sandbox' || import.meta.env.VITE_SUPABASE_URL!==url ||
    Capacitor.getPlatform()!=='ios') throw Error('sandbox_build_required');
  const {data,error}=await supabase.auth.getSession();
  if(error || data.session?.user.id!==owner || !data.session.access_token) throw Error('sandbox_account_required');
  return data.session;
}
async function request(proof?:Proof,refundCheck=false):Promise<SandboxStatus>{
  if(proof!==undefined && (!proof || !product(proof.productId) || typeof proof.transactionId!=='string' ||
    !/^\d{1,30}$/.test(proof.transactionId) || typeof proof.signedTransaction!=='string' ||
    proof.signedTransaction.length>65536 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(proof.signedTransaction))) throw Error('invalid_proof');
  const actor=await session();
  const response=await fetch(url+'/functions/v1/'+endpoint,{
    method:'POST',cache:'no-store',redirect:'error',
    body:JSON.stringify(proof?{action:'claim',signedTransaction:proof.signedTransaction}:{action:'status'}),
    headers:{Authorization:'Bearer '+actor.access_token,apikey:publicKey,'Content-Type':'application/json'},
    signal:AbortSignal.timeout(25000),
  });
  if(!response.ok) throw Error('sandbox_unavailable');
  const data=await response.json();
  await session();
  if(data?.environment!=='Sandbox' || data.bundleId!=='com.rfgforge.solapath' ||
    data.grantsAccess!==false || typeof data.checkoutEnabled!=='boolean' ||
    !['free','personal_plus','family'].includes(data.sandboxPlan) ||
    typeof data.evaluatedAt!=='string' || !Number.isFinite(Date.parse(data.evaluatedAt)) ||
    (data.sandboxPlan==='free' ? data.expiresAt!==null : typeof data.expiresAt!=='string' ||
      !(Date.parse(data.expiresAt)>Date.parse(data.evaluatedAt)))) throw Error('sandbox_unavailable');
  if(proof){
    if(!['recorded','already_recorded'].includes(data.status) ||
      data.transactionId!==proof.transactionId || data.productId!==proof.productId) throw Error('unconfirmed');
    await session();
    if(refundCheck){
      if(data.status!=='already_recorded')throw Error('refund_unavailable');
    }else await native.finish({accountToken:owner,transactionId:proof.transactionId,productId:proof.productId});
  }else if(data.status!=='available') throw Error('sandbox_unavailable');
  return {sandboxPlan:data.sandboxPlan,checkoutEnabled:data.checkoutEnabled,expiresAt:data.expiresAt,evaluatedAt:data.evaluatedAt};
}
export const sandboxStatus=()=>request();
export async function sandboxProducts(){
  await session();
  const {products}=await native.products();
  await session();
  // Keep Apple's localized price attached to its own ID. Omit ambiguous entries.
  return catalogOrder.flatMap(id=>{
    if(familyOnly && id!==familyMonthly)return [];
    const matches=products.filter(p=>p?.id===id);
    if(matches.length!==1)return [];
    const item=matches[0];
    return typeof item.price==='string' && item.price.trim() ? [item] : [];
  });
}
let busy=false;
let submittedPeriod:string|undefined;
// A submission is not a decision. Scope its display to this owner's same
// server-confirmed period, just like the duplicate submission guard.
export function familyRefundSubmitted(s:SandboxStatus|null){
  return familyOnly && s?.sandboxPlan==='family' && !!s.expiresAt && s.expiresAt===submittedPeriod;
}
export function canRequestFamilyRefund(s:SandboxStatus|null){
  return familyOnly && s?.sandboxPlan==='family' && s.checkoutEnabled===false &&
    !!s.expiresAt && s.expiresAt!==submittedPeriod && Date.parse(s.expiresAt)-Date.parse(s.evaluatedAt)>60000;
}

// A status alone cannot identify a transaction. Recheck the matching proof
// through the Sandbox endpoint, then require the same active period at presentation.
export async function requestFamilyRefund(displayed:SandboxStatus|null){
  if(busy)throw Error('busy');
  if(!canRequestFamilyRefund(displayed))throw Error('refund_unavailable');
  busy=true;
  try{
    const current=async()=>{
      const s=await request();
      if(!canRequestFamilyRefund(s)||s.expiresAt!==displayed?.expiresAt)throw Error('refund_unavailable');
      return s;
    };
    const first=await current();
    if((await native.customerFamilyStatus()).enabled!==true) throw Error('refund_unavailable');
    await session();
    const {proofs}=await native.transactions({accountToken:owner,refundOnly:true});
    if(!Array.isArray(proofs)||proofs.length>100)throw Error('refund_unavailable');
    const matches=proofs.filter(p=>p?.productId===familyMonthly);
    if(matches.length!==1)throw Error('refund_unavailable');
    const proof=matches[0];
    const accepted=await request(proof,true);
    if(!canRequestFamilyRefund(accepted)||accepted.expiresAt!==first.expiresAt)throw Error('refund_unavailable');
    await current();
    await session();
    const result=await native.customerFamilyRefund({accountToken:owner,transactionId:proof.transactionId,
      expiresMs:String(Date.parse(first.expiresAt!))});
    if(result.status==='cancelled')return 'cancelled';
    if(result.status!=='submitted')throw Error('refund_unconfirmed');
    submittedPeriod=first.expiresAt!;
    return 'submitted';
  }finally{busy=false;}
}

export async function sandboxAction(action:'restore'|'refresh'|'buy',productId?:string){
  if(busy) throw Error('busy');
  busy=true;
  try{
    await session();
    if(action!=='restore' && action!=='refresh' && action!=='buy') throw Error('invalid_action');
    if(action==='buy' && (!product(productId) || (familyOnly && productId!==familyMonthly))) throw Error('invalid_product');
    const first=await request();
    if(action==='buy' && !first.checkoutEnabled) throw Error('paused');
    // The isolated test uses its native package marker and still requires
    // a StoreKit-verified Sandbox transaction and matching server receipt.
    // Never fall back to this path after ordinary app verification fails.
    if(action==='buy'){
      try{
        if(familyOnly){
          if((await native.customerFamilyStatus()).enabled!==true) throw Error('family_test_disabled');
        }else if((await native.checkSandbox()).environment!=='Sandbox') throw Error('sandbox_required');
      }catch(error){throw stepError('sandbox_check',error);}
    }
    await session();
    if(action==='buy' && productId){
      if(!(await request()).checkoutEnabled) throw Error('paused');
      await session();
      let item:Awaited<ReturnType<Native['purchase']>>;
      try{
        item=await native.purchase({accountToken:owner,productId,mode:'standard',
          ...(familyOnly?{customerFamilyTest:true as const}:{})});
      }catch(error){if(familyOnly)throw purchaseError(error);throw error;}
      if(item.status==='cancelled' || item.status==='pending') return item.status;
      if(item.status!=='purchased' || !item.transactionId || !item.signedTransaction) throw Error('unconfirmed');
      try{await request({productId,transactionId:item.transactionId,signedTransaction:item.signedTransaction});}
      catch(error){
        if(familyOnly && error instanceof Error && error.message==='sandbox_unavailable')
          throw new SandboxStepError('purchase_claim','');
        throw error;
      }
      return 'recorded';
    }
    let proofs:Proof[];
    try{
      ({proofs}=await (action==='restore'?native.restore({accountToken:owner}):native.transactions({accountToken:owner})));
      if(!Array.isArray(proofs) || proofs.length>100) throw Error('invalid_proofs');
    }catch(error){throw stepError(action==='restore'?'restore':'transactions',error);}
    await session();
    let unresolved=false;
    for(const proof of proofs){
      await session();
      try{if(!proof) throw Error('invalid_proof'); await request(proof);}
      catch{unresolved=true;}
    }
    if(unresolved) throw Error('unconfirmed');
    return proofs.length?'recorded':'empty';
  }finally{busy=false;}
}

// "transactionsChanged" is a wake-up signal only. Never trust event data for access.
export function watchSandboxTransactions(notify:()=>void){
  if(!familyOnly || Capacitor.getPlatform()!=='ios')return ()=>{};
  let active=true;
  const handle=native.addListener('transactionsChanged',()=>{if(active)notify();}).catch(()=>null);
  return ()=>{active=false;void handle.then(h=>h?.remove()).catch(()=>{});};
}

// Only run on the isolated membership screen. No Apple prompt, sync or checkout.
// Keep the manual controls independent of the scheduler, including on lookup failure.
let checking:Promise<SandboxStatus>|undefined;
export async function sandboxRenewalStatus(current:()=>boolean):Promise<SandboxStatus>{
  // A listener can fire during a foreground read. Only the newest live caller follows it.
  while(checking){
    try{await checking;}catch{/* A later event can recover. */}
    if(!current())throw Error('stale_check');
  }
  if(!current())throw Error('stale_check');
  if(!familyOnly || busy)return sandboxStatus();
  checking=checkFamily(current);
  try{return await checking;}finally{checking=undefined;}
}
async function checkFamily(current:()=>boolean):Promise<SandboxStatus>{
  busy=true;
  try{
    const before=await request();
    if(before.checkoutEnabled || !current())return before;
    try{
      if((await native.customerFamilyStatus()).enabled!==true || !current())return before;
      await session();
      if(!current())return before;
      const {proofs}=await native.transactions({accountToken:owner});
      if(!Array.isArray(proofs)||proofs.length>100)throw Error('invalid_proofs');
      // StoreKit can return unfinished older periods as well as current entitlements.
      const seen=new Set<string>();
      for(const proof of proofs){
        if(!current())break;
        if(proof?.productId!==familyMonthly || seen.has(proof.transactionId))continue;
        seen.add(proof.transactionId);
        await session();
        if(!current())break;
        try{await request(proof);}catch{/* A stale proof must not block a later valid renewal. */}
      }
    }catch{/* Keep the authoritative status available for a manual check. */}
    return await request();
  }finally{busy=false;}
}
