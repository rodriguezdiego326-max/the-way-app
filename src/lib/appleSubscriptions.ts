import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import { getAppAdminRole } from '@/lib/appAdminEngine';

export type AppleProduct = { id: string; name: string; price: string; eligibleForIntro: boolean; introOfferPresent?: boolean; introOfferIsFreeTrial?: boolean; trialValue?: number; trialUnit?: string; trialPeriodCount?: number };
export type AppleTestMode = 'trial' | 'standard' | 'internal_diagnostic';
export function appleTrialStatus(product: AppleProduct) {
  const unitKnown = ['day', 'week', 'month', 'year'].includes(product.trialUnit ?? '');
  const valueKnown = typeof product.trialValue === 'number' && Number.isSafeInteger(product.trialValue) && product.trialValue > 0;
  const countValid = product.trialPeriodCount === undefined || product.trialPeriodCount === 1;
  const durationKnown = unitKnown && valueKnown && countValid;
  const duration = durationKnown && ((product.trialUnit === 'week' && product.trialValue === 1) || (product.trialUnit === 'day' && product.trialValue === 7));
  const offer = product.introOfferPresent === false ? 'missing' : product.introOfferIsFreeTrial === false ? 'not_free' : duration ? 'seven_day' : product.introOfferIsFreeTrial === true && durationKnown ? 'different_duration' : 'unknown';
  const eligibility = product.eligibleForIntro === true ? 'eligible' : product.eligibleForIntro === false ? 'ineligible' : 'unknown';
  return { offer, eligibility, trialAvailable: offer === 'seven_day' && eligibility === 'eligible' };
}
export type VerifiedAppleSample = { verified: true; environment: 'Sandbox'; grantsAccess: false; persistence: { outcome: 'stored' | 'already_stored' }; transactionId: string; productId: string; expiresAt: string; state: 'active_sample' | 'expired' | 'revoked' | 'superseded' };
const native = registerPlugin<{
  products(): Promise<{ products: AppleProduct[] }>;
  checkSandbox(): Promise<{ environment: string }>;
  internalCheckoutStatus(): Promise<{ enabled: boolean }>;
  purchase(options: { productId: string; accountToken: string; mode: AppleTestMode }): Promise<{ status: string; signedTransaction?: string }>;
  transactions(): Promise<{ transactions: string[] }>;
  restore(): Promise<{ transactions: string[] }>;
  finish(options: { transactionId: string }): Promise<void>;
  manage(): Promise<void>;
}>('AppleSubscriptions');

async function requireOwner() {
  if (Capacitor.getPlatform() !== 'ios') throw new Error('ios_required');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session || await getAppAdminRole() !== 'APP_OWNER') throw new Error('app_owner_required');
  return session.user.id;
}
export async function loadAppleProducts() {
  await requireOwner();
  const result = await native.products();
  return result.products;
}
// Read-only customer catalog. Purchase/restore test functions remain owner-only.
export async function loadMembershipProducts() {
  if (Capacitor.getPlatform() !== 'ios') throw new Error('ios_required');
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('sign_in_required');
  const result = await native.products();
  return result.products.filter(product => /^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/.test(product.id));
}
export async function verifyAppleTestEnvironment() {
  await requireOwner();
  const result = await native.checkSandbox();
  if (result.environment !== 'Sandbox') throw new Error('sandbox_required');
}
export function appleDiagnostic(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  return typeof code === 'string' && /^(apple_[a-z_]+:[A-Za-z0-9._]{1,80}:-?\d+(?::[A-Za-z0-9._]{1,80}:-?\d+)?|UNIMPLEMENTED|UNAVAILABLE)$/.test(code) ? code : 'apple_diagnostic_unavailable';
}
async function verifySample(signedTransaction: string): Promise<VerifiedAppleSample> {
  const { data, error } = await supabase.functions.invoke('apple-subscription-sandbox', { body: { signedTransaction } });
  if (error || data?.verified !== true || data?.environment !== 'Sandbox' || data?.grantsAccess !== false || typeof data?.transactionId !== 'string') throw new Error('verification_failed');
  // A valid signature is not proof that the durable ledger write succeeded.
  // On an ambiguous or rejected write, preserve the unfinished transaction for retry.
  if (data.persistence?.outcome !== 'stored' && data.persistence?.outcome !== 'already_stored') {
    throw new Error('verification_failed_persistence');
  }
  await native.finish({ transactionId: data.transactionId });
  return data;
}
export async function internalAppleCheckoutAvailable() {
  await requireOwner();
  try { return (await native.internalCheckoutStatus()).enabled === true; } catch { return false; }
}
export async function testApplePurchase(productId: string, mode: AppleTestMode = 'trial') {
  const accountToken = await requireOwner();
  if (mode === 'internal_diagnostic') {
    if (productId !== 'com.rfgforge.solapath.plus.monthly' || !await internalAppleCheckoutAvailable()) throw new Error('internal_checkout_disabled');
  } else {
    if (mode !== 'trial' && mode !== 'standard') throw new Error('invalid_purchase_mode');
    await verifyAppleTestEnvironment();
  }
  // Native code independently enforces the chosen checkout gate.
  const result = await native.purchase({ productId, accountToken, mode });
  if (result.status === 'cancelled' || result.status === 'pending') return { status: result.status, samples: [] };
  if (result.status !== 'purchased' || !result.signedTransaction) throw new Error('purchase_failed');
  return { status: 'verified', samples: [await verifySample(result.signedTransaction)] };
}
export async function restoreAppleSamples(restore: boolean) {
  await requireOwner();
  const result = restore ? await native.restore() : await native.transactions();
  const samples: VerifiedAppleSample[] = [];
  for (const transaction of result.transactions) samples.push(await verifySample(transaction));
  return samples;
}
export async function manageAppleSubscriptions() { await requireOwner(); await native.manage(); }
