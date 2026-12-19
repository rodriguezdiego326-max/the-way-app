import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from '@/lib/supabase';
import { getAppAdminRole } from '@/lib/appAdminEngine';

export type AppleProduct = { id: string; name: string; price: string; eligibleForIntro: boolean; introOfferPresent?: boolean; introOfferIsFreeTrial?: boolean; trialValue?: number; trialUnit?: string; trialPeriodCount?: number;
  introMode?: 'payAsYouGo' | 'payUpFront'; introPrice?: string; introValue?: number; introUnit?: string; introPeriodCount?: number;
};

function validPaidIntro(p: AppleProduct) {
  if (!(p.introOfferPresent === true && p.introOfferIsFreeTrial === false)) {
    return [p.introPrice, p.introMode, p.introUnit, p.introValue, p.introPeriodCount].every(value => value === undefined);
  }
  return (p.introMode === 'payAsYouGo' || (p.introMode === 'payUpFront' && p.introPeriodCount === 1))
    && typeof p.eligibleForIntro === 'boolean'
    && typeof p.introPrice === 'string' && /\p{Nd}/u.test(p.introPrice) && !/\p{Cc}/u.test(p.introPrice)
    && ['day','week','month','year'].includes(p.introUnit ?? '')
    && Number.isSafeInteger(p.introValue) && (p.introValue ?? 0) > 0
    && Number.isSafeInteger(p.introPeriodCount) && (p.introPeriodCount ?? 0) > 0
    && p.trialUnit === undefined && p.trialValue === undefined && p.trialPeriodCount === undefined;
}
export type AppleTestMode = 'trial' | 'standard' | 'internal_diagnostic';
export function appleTrialStatus(product: AppleProduct) {
  const unitKnown = ['day', 'week', 'month', 'year'].includes(product.trialUnit ?? '');
  const valueKnown = typeof product.trialValue === 'number' && Number.isSafeInteger(product.trialValue) && product.trialValue > 0;
  const countValid = product.trialPeriodCount === undefined || product.trialPeriodCount === 1;
  const durationKnown = unitKnown && valueKnown && countValid;
  const duration = durationKnown && ((product.trialUnit === 'week' && product.trialValue === 1) || (product.trialUnit === 'day' && product.trialValue === 7));
  const offer = product.introOfferPresent === false ? 'missing'
    : product.introOfferIsFreeTrial === false ? 'not_free'
    : product.introOfferPresent !== true || product.introOfferIsFreeTrial !== true || !durationKnown ? 'unknown'
    : duration ? 'seven_day' : 'different_duration';
  const eligibility = product.eligibleForIntro === true ? 'eligible' : product.eligibleForIntro === false ? 'ineligible' : 'unknown';
  return { offer, eligibility, trialAvailable: offer === 'seven_day' && eligibility === 'eligible' };
}
export type VerifiedAppleSample = { verified: true; environment: 'Sandbox'; grantsAccess: false; persistence: { outcome: 'stored' | 'already_stored' }; transactionId: string; productId: string; expiresAt: string; state: 'active_sample' | 'expired' | 'revoked' | 'superseded' };
type SandboxProof = { transactionId: string; productId: string; signedTransaction: string };
const sandboxProduct = /^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/;
const native = registerPlugin<{
  products(): Promise<{ products: AppleProduct[] }>;
  checkSandbox(): Promise<{ environment: string }>;
  internalCheckoutStatus(): Promise<{ enabled: boolean }>;
  purchase(options: { productId: string; accountToken: string; mode: AppleTestMode }): Promise<{ status: string; transactionId?: string; signedTransaction?: string }>;
  transactions(options: { accountToken: string }): Promise<{ proofs: SandboxProof[] }>;
  restore(options: { accountToken: string }): Promise<{ proofs: SandboxProof[] }>;
  finish(options: { transactionId: string; productId: string; accountToken: string }): Promise<void>;
  manage(): Promise<void>;
}>('AppleSubscriptions');

async function requireOwner() {
  if (Capacitor.getPlatform() !== 'ios') throw new Error('ios_required');
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session || await getAppAdminRole() !== 'APP_OWNER') throw new Error('app_owner_required');
  const after = await supabase.auth.getSession();
  if (after.error || after.data.session?.user.id !== session.user.id) throw new Error('account_changed');
  return session.user.id;
}
export async function loadAppleProducts() {
  await requireOwner();
  const result = await native.products();
  return result.products;
}
// Remember who saw a quote without adding account details to the product.
const catalogOwners = new WeakMap<AppleProduct, string>();
// Read-only customer catalog. Purchase/restore test functions remain owner-only.
export async function loadMembershipProducts() {
  if (Capacitor.getPlatform() !== 'ios') throw new Error('ios_required');
  const before = await supabase.auth.getSession();
  const account = before.data.session?.user.id;
  if (before.error || !account) throw new Error('sign_in_required');
  const { products } = await native.products();
  const after = await supabase.auth.getSession();
  if (after.error || after.data.session?.user.id !== account) throw new Error('account_changed');
  // A conflicting duplicate cannot establish which price or offer belongs to the selection.
  const rows = products.filter(p => typeof p?.id === 'string' && sandboxProduct.test(p.id));
  const usable = rows.filter(p => rows.filter(row => row.id === p.id).length === 1 && validPaidIntro(p)
    && typeof p.price === 'string' && /\p{Nd}/u.test(p.price) && !/\p{Cc}/u.test(p.price));
  for (const row of usable) catalogOwners.set(row, account);
  return usable;
}

export async function recheckMembershipQuote(shown: AppleProduct): Promise<string> {
  const owner = catalogOwners.get(shown);
  if (!owner) throw new Error('account_changed');
  const snapshot = { ...shown };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const current = await Promise.race([
      loadMembershipProducts(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('catalog_timeout')), 15000);
      }),
    ]);
    const selected = current.find(row => row.id === snapshot.id);
    if (!selected) throw new Error('quote_unavailable');
    if (catalogOwners.get(selected) !== owner) throw new Error('account_changed');
    const fields = ['price', 'eligibleForIntro', 'introOfferPresent', 'introOfferIsFreeTrial',
      'trialValue', 'trialUnit', 'trialPeriodCount', 'introMode', 'introPrice', 'introValue', 'introUnit', 'introPeriodCount'] as const;
    if (fields.some(field => selected[field] !== snapshot[field])) throw new Error('quote_changed');
    return owner;
  } catch (error) {
    if (error instanceof Error && ['account_changed', 'sign_in_required', 'quote_changed'].includes(error.message)) throw error;
    throw new Error('quote_unavailable');
  } finally {
    clearTimeout(timer);
  }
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
async function sameOwner(accountToken: string) {
  if (await requireOwner() !== accountToken) throw new Error('account_changed');
}
async function verifySample(proof: SandboxProof, accountToken: string): Promise<VerifiedAppleSample> {
  if (!proof || typeof proof.transactionId !== 'string' || !/^\d{1,30}$/.test(proof.transactionId) ||
      typeof proof.productId !== 'string' || !sandboxProduct.test(proof.productId) ||
      typeof proof.signedTransaction !== 'string' || proof.signedTransaction.length > 30000 ||
      !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(proof.signedTransaction)) throw new Error('invalid_sandbox_proof');
  await sameOwner(accountToken);
  const { signedTransaction } = proof;
  const { data, error } = await supabase.functions.invoke('apple-subscription-sandbox', { body: { signedTransaction } });
  if (error || data?.verified !== true || data?.environment !== 'Sandbox' || data?.grantsAccess !== false ||
      data.transactionId !== proof.transactionId || data.productId !== proof.productId) throw new Error('verification_failed');
  // A valid signature is not proof that the durable ledger write succeeded.
  // On an ambiguous or rejected write, preserve the unfinished transaction for retry.
  if (data.persistence?.outcome !== 'stored' && data.persistence?.outcome !== 'already_stored') {
    throw new Error('verification_failed_persistence');
  }
  await sameOwner(accountToken);
  await native.finish({ transactionId: proof.transactionId, productId: proof.productId, accountToken });
  return data;
}
export async function internalAppleCheckoutAvailable() {
  await requireOwner();
  try { return (await native.internalCheckoutStatus()).enabled === true; } catch { return false; }
}
export async function testApplePurchase(productId: string, mode: AppleTestMode = 'trial') {
  const accountToken = await requireOwner();
  if (!sandboxProduct.test(productId)) throw new Error('invalid_product');
  if (mode === 'internal_diagnostic') {
    if (productId !== 'com.rfgforge.solapath.plus.monthly' || !await internalAppleCheckoutAvailable()) throw new Error('internal_checkout_disabled');
  } else {
    if (mode !== 'trial' && mode !== 'standard') throw new Error('invalid_purchase_mode');
    await verifyAppleTestEnvironment();
  }
  // Native code independently enforces the chosen checkout gate.
  await sameOwner(accountToken);
  const result = await native.purchase({ productId, accountToken, mode });
  if (result.status === 'cancelled' || result.status === 'pending') return { status: result.status, samples: [] };
  if (result.status !== 'purchased' || !result.signedTransaction || !result.transactionId) throw new Error('purchase_failed');
  return { status: 'verified', samples: [await verifySample({
    productId, transactionId: result.transactionId, signedTransaction: result.signedTransaction,
  }, accountToken)] };
}
export async function restoreAppleSamples(restore: boolean) {
  const accountToken = await requireOwner();
  const { proofs } = restore ? await native.restore({ accountToken }) : await native.transactions({ accountToken });
  await sameOwner(accountToken);
  if (!Array.isArray(proofs) || proofs.length > 100) throw new Error('invalid_sandbox_proof');
  const samples: VerifiedAppleSample[] = [];
  for (const proof of proofs) samples.push(await verifySample(proof, accountToken));
  return samples;
}
export async function manageAppleSubscriptions() { await requireOwner(); await native.manage(); }
