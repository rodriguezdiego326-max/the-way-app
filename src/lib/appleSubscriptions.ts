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
type SandboxProof = { transactionId: string; productId: string; signedTransaction: string };
type SandboxPurchase = ({ status: 'purchased' } & SandboxProof) | { status: 'cancelled' | 'pending' };
const native = registerPlugin<{
  products(): Promise<{ products: AppleProduct[] }>;
  checkSandbox(): Promise<{ environment: string }>;
  internalCheckoutStatus(): Promise<{ enabled: boolean }>;
  purchase(options: { productId: string; accountToken: string; mode: AppleTestMode }): Promise<SandboxPurchase>;
  transactions(options: { accountToken: string }): Promise<{ transactions: SandboxProof[] }>;
  restore(options: { accountToken: string }): Promise<{ transactions: SandboxProof[] }>;
  finish(options: { accountToken: string; transactionId: string }): Promise<void>;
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
async function sandboxSession(accountToken: string) {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || session?.user.id !== accountToken || !session.access_token) throw new Error('account_changed');
  return session;
}
async function verifySample(proof: SandboxProof, accountToken: string): Promise<VerifiedAppleSample> {
  if (!proof || typeof proof.transactionId !== 'string' || !/^[1-9][0-9]{0,19}$/.test(proof.transactionId) ||
      typeof proof.productId !== 'string' || typeof proof.signedTransaction !== 'string' || !proof.signedTransaction) {
    throw new Error('invalid_purchase_proof');
  }
  const session = await sandboxSession(accountToken);
  const { data, error } = await supabase.functions.invoke('apple-subscription-sandbox', {
    body: { signedTransaction: proof.signedTransaction },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (error || data?.verified !== true || data?.environment !== 'Sandbox' || data?.grantsAccess !== false ||
      data?.transactionId !== proof.transactionId || data?.productId !== proof.productId) throw new Error('verification_failed');
  // A valid signature is not proof that the durable ledger write succeeded.
  // On an ambiguous or rejected write, preserve the unfinished transaction for retry.
  if (data.persistence?.outcome !== 'stored' && data.persistence?.outcome !== 'already_stored') {
    throw new Error('verification_failed_persistence');
  }
  await sandboxSession(accountToken);
  await native.finish({ accountToken, transactionId: proof.transactionId });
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
  await sandboxSession(accountToken);
  const result = await native.purchase({ productId, accountToken, mode });
  if (result.status === 'cancelled' || result.status === 'pending') return { status: result.status, samples: [] };
  if (result.status !== 'purchased' || result.productId !== productId) throw new Error('purchase_failed');
  return { status: 'verified', samples: [await verifySample(result, accountToken)] };
}
export async function restoreAppleSamples(restore: boolean) {
  const accountToken = await requireOwner();
  await sandboxSession(accountToken);
  const result = restore ? await native.restore({ accountToken }) : await native.transactions({ accountToken });
  await sandboxSession(accountToken);
  const samples: VerifiedAppleSample[] = [];
  for (const transaction of result.transactions) samples.push(await verifySample(transaction, accountToken));
  return samples;
}
export async function manageAppleSubscriptions() { await requireOwner(); await native.manage(); }
