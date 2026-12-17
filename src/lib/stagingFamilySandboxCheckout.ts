import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import type { AppleProduct } from '@/lib/appleSubscriptions';

const accountToken = '38bd8279-0a13-462b-9563-45d5c830ea5d';
const productId = 'com.rfgforge.solapath.staging.family.monthly';

export const stagingFamilyCheckoutEnabled =
  import.meta.env.MODE === 'staging-recovery' &&
  import.meta.env.VITE_STAGING_FAMILY_SANDBOX_CHECKOUT === 'true';

const native = registerPlugin<{
  products(): Promise<{ products: AppleProduct[] }>;
  purchase(options: { productId: string; accountToken: string; mode: 'standard' }): Promise<{
    status: string;
    transactionId?: string;
    signedTransaction?: string;
  }>;
  transactions(): Promise<{ transactions: string[] }>;
  restore(options: { accountToken: string }): Promise<{ transactions: string[] }>;
  finish(options: { transactionId: string; accountToken: string }): Promise<void>;
  manage(): Promise<void>;
  stagingRefund(options: { accountToken: string }): Promise<{ status: string }>;
}>('AppleSubscriptions');

async function requireStagingAccount() {
  if (!stagingFamilyCheckoutEnabled || Capacitor.getPlatform() !== 'ios') {
    throw new Error('staging_ios_required');
  }
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || session?.user.id !== accountToken) throw new Error('staging_account_required');
  return session;
}

export async function loadStagingFamilyProduct() {
  await requireStagingAccount();
  const { products } = await native.products();
  return products.find(product => product.id === productId);
}

async function verifyReceipt(signedTransaction: string, expectedTransactionId?: string) {
  const session = await requireStagingAccount();
  const { data, error } = await supabase.functions.invoke('apple-staging-family-checkout', {
    body: { signedTransaction },
    headers: { Authorization: 'Bearer ' + session.access_token },
  });
  if (error?.context instanceof Response && error.context.status === 409) return false;
  if (error || data?.status !== 'verified' || data.environment !== 'Sandbox' ||
      data.productId !== productId || typeof data.transactionId !== 'string' ||
      !/^\d{1,30}$/.test(data.transactionId) ||
      (expectedTransactionId && data.transactionId !== expectedTransactionId)) {
    throw new Error('sandbox_receipt_verification_failed');
  }
  await requireStagingAccount();
  await native.finish({ transactionId: data.transactionId, accountToken });
  return true;
}

export async function purchaseStagingFamily() {
  await requireStagingAccount();
  const result = await native.purchase({ productId, accountToken, mode: 'standard' });
  if (result.status === 'cancelled' || result.status === 'pending' || result.status === 'restore_required') {
    return result.status;
  }
  if (result.status !== 'purchased' || !result.signedTransaction || !result.transactionId) {
    throw new Error('sandbox_receipt_verification_failed');
  }
  return await verifyReceipt(result.signedTransaction, result.transactionId) ? 'verified' : 'restore_required';
}

export async function refreshStagingFamilyPurchase(explicitRestore = false) {
  await requireStagingAccount();
  const { transactions } = explicitRestore
    ? await native.restore({ accountToken })
    : await native.transactions();
  await requireStagingAccount();
  let verified = false;
  for (const signedTransaction of transactions.slice(0, 6)) {
    if (await verifyReceipt(signedTransaction)) verified = true;
  }
  return verified;
}

export async function manageStagingFamilySubscription() {
  await requireStagingAccount();
  await native.manage();
}

export async function requestStagingFamilyRefund() {
  await requireStagingAccount();
  const { status } = await native.stagingRefund({ accountToken });
  await requireStagingAccount();
  if (status !== 'submitted' && status !== 'cancelled') throw new Error('sandbox_refund_unconfirmed');
  return status;
}
