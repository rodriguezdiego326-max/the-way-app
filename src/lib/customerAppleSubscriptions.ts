// Release candidate. Native production build marker is false; the server
// and database also default to disabled. No checkout is currently exposed.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { checkoutStorage } from '@/lib/secureStorage';
import { supabase } from '@/lib/supabase';

export type CustomerPlan = 'free' | 'personal_plus' | 'family';
export type CheckoutReview = {
  id: string;
  target: Exclude<CustomerPlan, 'free'>;
  changingTier: boolean;
  outcome: 'pending' | 'unconfirmed' | 'verified';
};
export type CustomerBillingStatus = { enabled: false; unavailable?: true } | { enabled: true; checkoutEnabled: boolean; plan: CustomerPlan; review?: CheckoutReview; reviewUnavailable?: true };
type PurchaseProof = { transactionId: string; signedTransaction: string };
type Result = { status: 'purchased' | 'cancelled' | 'pending'; transactionId?: string; signedTransaction?: string };
const native = registerPlugin<{
  productionCheckoutStatus(): Promise<{ enabled: boolean }>;
  productionPurchase(input: { productId: string; accountToken: string }): Promise<Result>;
  productionTransactions(input: { accountToken: string }): Promise<{ transactions: PurchaseProof[] }>;
  productionRestore(input: { accountToken: string }): Promise<{ transactions: PurchaseProof[] }>;
  productionFinish(input: { accountToken: string; transactionId: string }): Promise<void>;
}>('AppleSubscriptions');
const uuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const product = /^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/;
const proof = (x: PurchaseProof) => x && typeof x.transactionId === 'string' && /^\d{1,30}$/.test(x.transactionId) && typeof x.signedTransaction === 'string' && x.signedTransaction.length <= 65536 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x.signedTransaction);
let busy = false;
async function session() {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session || !uuid(data.session.user.id)) throw new Error('sign_in_required');
  return data.session;
}
async function sameAccount(account: string) {
  const s = await session();
  if (s.user.id !== account) throw new Error('account_changed');
  return s;
}
// A device-local precaution only. Neither the record nor its removal can
// grant access, finish a transaction or override the server checkout flag.
async function reviewKey(account: string) {
  const input = new TextEncoder().encode('solapath-checkout-v1/' + account.toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
}
async function readReview(key: string): Promise<CheckoutReview | null> {
  const raw = await checkoutStorage.read(key);
  if (raw === null) return null;
  const value = JSON.parse(raw);
  if (!value || !uuid(value.id) || !['personal_plus','family'].includes(value.target) ||
      typeof value.changingTier !== 'boolean' || !['verified','pending','unconfirmed'].includes(value.outcome)) {
    throw Error('review_unavailable');
  }
  const { id, target, changingTier, outcome } = value;
  return { id, target, changingTier, outcome };
}
async function saveReview(key: string, review: CheckoutReview) {
  const raw = JSON.stringify(review);
  await checkoutStorage.write(key, raw);
  if (await checkoutStorage.read(key) !== raw) throw Error('review_unavailable');
}
async function clearReview(key: string, id: string) {
  if ((await readReview(key))?.id !== id) throw Error('review_changed');
  await checkoutStorage.remove(key);
  if (await checkoutStorage.read(key) !== null) throw Error('review_unavailable');
}
// Serialize review operations so an old status response cannot remove a
// newer attempt between reading its ID and removing the record.
let reviewQueue = Promise.resolve();
function withReview<T>(work: () => Promise<T>): Promise<T> {
  const next = reviewQueue.then(work);
  reviewQueue = next.then(() => {}, () => {});
  return next;
}
async function reviewStatus(account: string, plan: CustomerPlan, started: number) {
  return withReview(async () => {
    const key = await reviewKey(account);
    const review = await readReview(key);
    if (!review) return {};
    if (started === generation && !sheetOpen && review.target === plan &&
        (review.changingTier || review.outcome === 'verified')) {
      await clearReview(key, review.id);
      return {};
    }
    return { review };
  });
}
let generation = 0;
let sheetOpen = false;

type FamilySeatAction = {action:'family_list'} | {action:'family_invite';familyId:string;recipientId:string} | {action:'family_accept'|'family_revoke';invitationId:string};
async function request(account: string, body: { action: 'status' } | { action: 'claim'; signedTransaction: string } | FamilySeatAction) {
  const s = await sameAccount(account);
  const { data, error } = await supabase.functions.invoke('apple-subscription-production', { body, headers: { Authorization: 'Bearer ' + s.access_token } });
  if (error) throw new Error('billing_unavailable');
  await sameAccount(account);
  return data;
}
export async function loadCustomerBillingStatus(): Promise<CustomerBillingStatus> {
  if (Capacitor.getPlatform() !== 'ios') return { enabled: false };
  try {
    if ((await native.productionCheckoutStatus()).enabled !== true) return { enabled: false };
    const s = await session();
    const started = generation;
    const data = await request(s.user.id, { action: 'status' });
    if (data?.status === 'disabled') return { enabled: false };
    if (data?.status !== 'available' || typeof data.checkoutEnabled !== 'boolean' || !['free','personal_plus','family'].includes(data.plan)) return { enabled: false, unavailable: true };
    const local = await reviewStatus(s.user.id, data.plan, started).catch(() => ({ reviewUnavailable: true as const }));
    await sameAccount(s.user.id);
    return { enabled: true, checkoutEnabled: data.checkoutEnabled, plan: data.plan, ...local };
  } catch { return { enabled: false, unavailable: true }; }
}
async function requireEnabled(account: string) {
  const status = await loadCustomerBillingStatus();
  if (!status.enabled) throw new Error(status.unavailable ? 'plan_unavailable' : 'billing_disabled');
  await sameAccount(account);
  return status;
}
async function acknowledge(account: string, row: PurchaseProof) {
  if (!proof(row)) throw new Error('invalid_purchase_proof');
  const data = await request(account, { action: 'claim', signedTransaction: row.signedTransaction });
  if (!['bound','already_bound'].includes(data?.status) || data.environment !== 'Production' || data.transactionId !== row.transactionId) throw new Error('verification_unconfirmed');
  await sameAccount(account);
  await native.productionFinish({ accountToken: account, transactionId: row.transactionId });
}
export async function purchaseCustomerMembership(productId: string): Promise<'verified'|'cancelled'|'pending'> {
  if (!product.test(productId) || busy) throw new Error('purchase_unavailable');
  busy = true;
  try {
    const account = (await session()).user.id;
    // Recheck even if the app rendered an enabled button before a pause.
    const status = await requireEnabled(account);
    if (!status.checkoutEnabled) throw new Error('checkout_paused');
    if (status.reviewUnavailable) throw Error('review_unavailable');
    if (status.review) throw Error('checkout_review');
    const target = productId.includes('.family.') ? 'family' : 'personal_plus';
    const review: CheckoutReview = { id: crypto.randomUUID(), target, changingTier: status.plan !== target, outcome: 'unconfirmed' };
    generation++;
    sheetOpen = true;
    const key = await withReview(async () => {
      const k = await reviewKey(account);
      if (await readReview(k)) throw Error('checkout_review');
      await saveReview(k, review);
      return k;
    }).catch(error => { throw Error(error?.message === 'checkout_review' ? 'checkout_review' : 'review_unavailable'); });
    try {
      await sameAccount(account);
    } catch (error) {
      // We have not handed off to StoreKit. Retire only this attempt.
      await withReview(() => clearReview(key, review.id)).catch(() => {});
      throw error;
    }
    const result = await native.productionPurchase({ productId, accountToken: account });
    // Update only the initiating account, including on a switch in the sheet.
    if (result.status === 'cancelled' || result.status === 'pending') {
      await withReview(() => result.status === 'cancelled'
        ? clearReview(key, review.id)
        : saveReview(key, { ...review, outcome: 'pending' })
      ).catch(() => { throw Error('review_update_failed'); });
    }
    // The sheet may outlive the initiating login, including for pending
    // or cancelled results that never reach receipt verification.
    await sameAccount(account);
    if (result.status === 'cancelled' || result.status === 'pending') return result.status;
    if (result.status !== 'purchased' || !result.transactionId || !result.signedTransaction) throw new Error('purchase_unconfirmed');
    await acknowledge(account, { transactionId: result.transactionId, signedTransaction: result.signedTransaction });
    await withReview(() => review.changingTier
      ? saveReview(key, { ...review, outcome: 'verified' })
      : clearReview(key, review.id)).catch(() => { throw Error('review_update_failed'); });
    await sameAccount(account);
    return 'verified';
  } finally { sheetOpen = false; busy = false; }
}
// Explicit acknowledgement from the review UI. No checkout or Apple call.
export async function dismissCheckoutReview(id: string): Promise<void> {
  if (busy || !uuid(id)) throw Error('review_changed');
  busy = true;
  try {
    const account = (await session()).user.id;
    const status = await requireEnabled(account);
    if (status.review?.id !== id) throw Error('review_changed');
    await withReview(async () => {
      const key = await reviewKey(account);
      await sameAccount(account);
      await clearReview(key, id);
    });
    await sameAccount(account);
  } finally { busy = false; }
}
export async function restoreCustomerMembership(explicitRestore: boolean): Promise<{ verified: number; unresolved: number }> {
  if (busy) throw new Error('purchase_busy');
  busy = true;
  try {
    const account = (await session()).user.id;
    await requireEnabled(account);
    const result = explicitRestore ? await native.productionRestore({ accountToken: account }) : await native.productionTransactions({ accountToken: account });
    if (!Array.isArray(result.transactions) || result.transactions.length > 100) throw new Error('invalid_restore_result');
    let verified=0, unresolved=0;
    for (const row of result.transactions) {
      await sameAccount(account);
      try { await acknowledge(account,row); verified++; } catch { unresolved++; }
    }
    // The Apple prompt can outlive the session. Even an empty list or a
    // completed final acknowledgement must belong to the current account.
    await sameAccount(account);
    return { verified, unresolved };
  } finally { busy = false; }
}

export type CustomerFamilySeat = {invitation_id:string;family_id:string;purchaser_id:string;recipient_id:string;state:'pending'|'accepted';expires_at:string};
export async function listCustomerFamilySeats(): Promise<CustomerFamilySeat[]> {
  const account = (await session()).user.id;
  await requireEnabled(account);
  const data=await request(account,{action:'family_list'});
  if(data?.status!=='ok'||!Array.isArray(data.result)||data.result.length>10)throw Error('family_seats_unavailable');
  const rows:unknown[]=data.result;
  return rows.map(row=>{
    if(!row||typeof row!=='object')throw Error('invalid_seat');
    const r=row as CustomerFamilySeat;
    if(![r.invitation_id,r.family_id,r.purchaser_id,r.recipient_id].every(uuid)||
      (r.purchaser_id!==account&&r.recipient_id!==account)||!['pending','accepted'].includes(r.state)||
      typeof r.expires_at!=='string'||!Number.isFinite(Date.parse(r.expires_at)))throw Error('invalid_seat');
    return r;
  });
}
export async function manageCustomerFamilySeat(action:Exclude<FamilySeatAction,{action:'family_list'}>):Promise<boolean>{
  const account=(await session()).user.id;
  await requireEnabled(account);
  if(action.action==='family_invite'){
    if(!uuid(action.familyId)||!uuid(action.recipientId)||action.recipientId===account)throw Error('invalid_seat_request');
  }else if(!uuid(action.invitationId))throw Error('invalid_seat_request');
  const data=await request(account,action);
  if(data?.status!=='ok')throw Error('family_seats_unavailable');
  return action.action==='family_invite'?uuid(data.result):data.result===true;
}
