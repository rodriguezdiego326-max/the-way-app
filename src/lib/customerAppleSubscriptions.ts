// Release candidate. Native production build marker is false; the server
// and database also default to disabled. No checkout is currently exposed.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/lib/supabase';

export type CustomerPlan = 'free' | 'personal_plus' | 'family';
export type CustomerBillingStatus = { enabled: boolean; plan?: CustomerPlan };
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
async function request(account: string, body: { action: 'status' } | { action: 'claim'; signedTransaction: string }) {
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
    const data = await request(s.user.id, { action: 'status' });
    if (data?.status !== 'available' || data.checkoutEnabled !== true || !['free','personal_plus','family'].includes(data.plan)) return { enabled: false };
    return { enabled: true, plan: data.plan };
  } catch { return { enabled: false }; }
}
async function requireEnabled(account: string) {
  if (!(await loadCustomerBillingStatus()).enabled) throw new Error('billing_disabled');
  await sameAccount(account);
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
    await requireEnabled(account);
    const result = await native.productionPurchase({ productId, accountToken: account });
    if (result.status === 'cancelled' || result.status === 'pending') return result.status;
    if (result.status !== 'purchased' || !result.transactionId || !result.signedTransaction) throw new Error('purchase_unconfirmed');
    await acknowledge(account, { transactionId: result.transactionId, signedTransaction: result.signedTransaction });
    return 'verified';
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
    return { verified, unresolved };
  } finally { busy = false; }
}
