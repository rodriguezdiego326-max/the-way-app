import { trackLogin } from './sameLogin';
// Release candidate. Native production build marker is false; the server
// and database also default to disabled. No checkout is currently exposed.
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { AppleProduct } from './appleSubscriptions';
import { checkoutStorage } from '@/lib/secureStorage';
import { supabase } from '@/lib/supabase';

export type CustomerPlan = 'free' | 'personal_plus' | 'family';
export type CheckoutReview = {
  id: string;
  target: Exclude<CustomerPlan, 'free'>;
  changingTier: boolean;
  outcome: 'pending' | 'unconfirmed' | 'verified';
};
export type DailyAskLimits = Readonly<{ free: number; personal_plus: number; family: number }>;
function validLimits(value: unknown): value is DailyAskLimits {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const { free, personal_plus, family } = value as DailyAskLimits;
  return [free, personal_plus, family].every(n => Number.isInteger(n) && n >= 1 && n <= 10000);
}
type AskAllowance = Readonly<{ day: string; remaining: number; limit: number; viaFamily?: true }>;
function currentAllowance(value: unknown, plan: CustomerPlan): AskAllowance | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const { day, remaining, limit } = value as AskAllowance;
  if (day === new Date().toISOString().slice(0, 10) && Number.isInteger(limit) && limit > 0 && limit <= 10000 &&
      Number.isInteger(remaining) && remaining >= 0 && remaining <= limit) {
    const viaFamily = plan === 'free' && (value as AskAllowance).viaFamily === true;
    return viaFamily ? { day, remaining, limit, viaFamily: true } : { day, remaining, limit };
  }
}
export type CustomerBillingStatus = { enabled: false; unavailable?: true } | { enabled: true; checkoutEnabled: boolean; balanceConflict?: true; dailyAsk?: DailyAskLimits; askAllowance?: AskAllowance; plan: CustomerPlan; review?: CheckoutReview; reviewUnavailable?: true; receiptCheck?: 'unfinished' | 'unavailable' };
type PurchaseProof = { transactionId: string; signedTransaction: string };
type Result = { status: 'purchased' | 'cancelled' | 'pending' | 'interrupted' | 'checkout_not_started' | 'quote_changed'; transactionId?: string; signedTransaction?: string };
const native = registerPlugin<{
  productionCheckoutStatus(): Promise<{ enabled: boolean }>;
  productionPurchase(input: { productId: string; accountToken: string; displayedQuote?: string }): Promise<Result>;
  addListener(event: 'transactionsChanged', notify: () => void): Promise<{ remove: () => Promise<void> }>;
  productionUnfinished(input: { accountToken: string }): Promise<{ transactions: PurchaseProof[] }>;
  productionTransactions(input: { accountToken: string }): Promise<{ transactions: PurchaseProof[] }>;
  productionRestore(input: { accountToken: string }): Promise<{ transactions: PurchaseProof[] }>;
  productionFinish(input: { accountToken: string; transactionId: string }): Promise<{ status: 'finished' | 'not_pending'; transactionId: string }>;
}>('AppleSubscriptions');
const uuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const product = /^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/;
const proof = (x: PurchaseProof) => x && typeof x.transactionId === 'string' && /^\d{1,30}$/.test(x.transactionId) && typeof x.signedTransaction === 'string' && x.signedTransaction.length <= 65536 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x.signedTransaction);
let busy = false;
const idle = new Set<() => void>();
const finished = new Set<(account: string, id: string) => void>();
const refresh = new Set<() => void>();
function releaseBilling() {
  busy = false;
  const waiting = Array.from(idle);
  idle.clear();
  for (const wake of waiting) wake();
}
export function onCustomerBillingRefresh(listener: () => void) {
  refresh.add(listener);
  return () => { refresh.delete(listener); };
}
async function session() {
  const { data, error } = await bounded(supabase.auth.getSession());
  if (error || !data.session || !uuid(data.session.user.id)) throw new Error('sign_in_required');
  return data.session;
}
type LoginCheck = ReturnType<typeof trackLogin>;
async function sameAccount(account: string, sameLogin?: LoginCheck) {
  const s = await session();
  if (s.user.id !== account || (sameLogin && !sameLogin(s))) throw new Error('account_changed');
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
// The deletion coordinator calls this only after a confirmed server deletion.
// Never touch a StoreKit transaction or the session of a different user.
export async function forgetDeletedCheckoutReview(owner: string) {
  if (Capacitor.getPlatform() !== 'ios') return;
  if (!uuid(owner) || busy) throw Error('review_cleanup_pending');
  busy = true;
  try {
    await withReview(async () => {
      const key = await reviewKey(owner);
      // An unreadable or damaged reminder still belongs to this key.
      await checkoutStorage.remove(key);
      if (await checkoutStorage.read(key) !== null) throw Error('review_cleanup_pending');
    });
  } finally { releaseBilling(); }
}
async function reviewStatus(account: string, plan: CustomerPlan, current: () => boolean, verify: () => Promise<void>) {
  return withReview(async () => {
    const key = await reviewKey(account);
    const review = await bounded(readReview(key));
    if (!review) return {};
    if (current() && review.target === plan &&
        (review.changingTier || review.outcome === 'verified')) {
      // The review lock already protects this read. Check freshness again
      // immediately before removal, including time spent awaiting auth.
      await verify();
      if (!current()) return { review };
      await checkoutStorage.remove(key);
      if (await checkoutStorage.read(key) !== null) throw Error('review_unavailable');
      return {};
    }
    return { review };
  });
}
let generation = 0;
let latestPlanRead = 0;
let transactionRevision = 0;
let sheetOpen = false;

type FamilySeatAction = {action:'family_list'} | {action:'family_invite';familyId:string;recipientId:string} | {action:'family_accept'|'family_revoke';invitationId:string};
// Bound passive reads and server acknowledgements only. A timeout does
// not cancel a server write. Only a fresh confirmation can finish it.
async function bounded<T>(work: Promise<T>): Promise<T> {
  // On resume a resolved bridge call may run before an overdue timer. A
  // delayed acknowledgement still needs confirmation in a fresh scan.
  const deadline = Date.now() + 15000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error('billing_timeout')), 15000);
    })]);
    if (Date.now() >= deadline) throw Error('billing_timeout');
    return result;
  } finally { clearTimeout(timer); }
}
async function readUnfinished(account: string) {
  const result = await bounded(native.productionUnfinished({ accountToken: account }));
  if (!Array.isArray(result?.transactions)) throw Error('invalid_queue');
  return result.transactions;
}
async function request(account: string, body: { action: 'status', termsVersion: 1 } | { action: 'claim'; signedTransaction: string } | FamilySeatAction, current?: () => boolean, sameLogin?: LoginCheck) {
  const s = await sameAccount(account, sameLogin);
  if (current && !current()) throw Error(body.action === 'family_accept' ? 'invitation_expired' : 'recovery_stopped');
  const invocation = supabase.functions.invoke('apple-subscription-production', { body, headers: { Authorization: 'Bearer ' + s.access_token } });
  const { data, error } = await bounded(invocation);
  if (error) throw new Error('billing_unavailable');
  await sameAccount(account, sameLogin);
  return data;
}
export function loadCustomerBillingStatus(current?: () => boolean): Promise<CustomerBillingStatus> {
  return readBillingStatus(true, current);
}
async function readBillingStatus(inspectQueue: boolean, current?: () => boolean, expected?: { account: string; login?: LoginCheck }): Promise<CustomerBillingStatus> {
  if (Capacitor.getPlatform() !== 'ios') return { enabled: false };
  const read = ++latestPlanRead, started = generation;
  const canRetire = () => read === latestPlanRead && started === generation && !sheetOpen && (!current || current());
  try {
    // The native availability check can outlive the screen's original login.
    // Bind the status request before yielding to the bridge, including on Restore.
    if (current && !current()) return { enabled: false };
    const s = expected ? await sameAccount(expected.account, expected.login) : await session();
    const sameLogin = expected?.login ?? trackLogin(s);
    if ((await bounded(native.productionCheckoutStatus())).enabled !== true || (current && !current())) return { enabled: false };
    const verify = async () => {
      if (!sameLogin(await sameAccount(s.user.id))) throw Error('account_changed');
    };
    const data = await request(s.user.id, { action: 'status', termsVersion: 1 }, current, sameLogin);
    if (current && !current()) return { enabled: false };
    if (data?.status === 'disabled') return { enabled: false };
    if (data?.status !== 'available' || typeof data.checkoutEnabled !== 'boolean' || !['free','personal_plus','family'].includes(data.plan)) return { enabled: false, unavailable: true };
    const local = await reviewStatus(s.user.id, data.plan, canRetire, verify).catch(() => ({ reviewUnavailable: true as const }));
    await verify();
    const offered: DailyAskLimits | undefined = data.checkoutEnabled && validLimits(data.dailyAsk) ? data.dailyAsk : undefined;
    const allowance = currentAllowance(data.askAllowance, data.plan);
    // An absent marker (or false) means personal access. Do not normalize
    // a malformed marker or a shared allowance on a paid personal plan.
    const marker: unknown = data.askAllowance?.viaFamily;
    const sharingConflict = marker !== undefined && marker !== false &&
      (marker !== true || data.plan !== 'free');
    const tier: CustomerPlan = allowance?.viaFamily ? 'personal_plus' : data.plan;
    // Never present two different daily limits in a single purchase decision.
    // A missing optional balance is fine. A conflicting cap needs a fresh read.
    const conflict = sharingConflict || !!(offered && allowance && allowance.limit !== offered[tier]);
    const dailyAsk = conflict ? undefined : offered;
    const status: CustomerBillingStatus = { enabled: true, checkoutEnabled: !!dailyAsk, plan: data.plan, ...local, ...(dailyAsk ? { dailyAsk } : {}) };
    if (conflict) status.balanceConflict = true;
    if (allowance && !conflict) status.askAllowance = allowance;
    if (inspectQueue && offered && !status.review && !status.reviewUnavailable) {
      try {
        if ((await readUnfinished(s.user.id)).length) status.receiptCheck = 'unfinished';
      } catch { status.receiptCheck = 'unavailable'; }
      await verify();
    }
    if (current && !current()) return { enabled: false };
    // Queue inspection may cross the daily reset even on a visible screen.
    if (status.askAllowance && status.askAllowance.day !== new Date().toISOString().slice(0, 10)) delete status.askAllowance;
    return status;
  } catch { return { enabled: false, unavailable: true }; }
}
async function requireEnabled(account: string, current?: () => boolean, original?: LoginCheck) {
  // Recovery must still run when a receipt is outstanding.
  const status = await readBillingStatus(false, current, { account, login: original });
  if (!status.enabled) throw new Error(status.unavailable ? 'plan_unavailable' : 'billing_disabled');
  await sameAccount(account, original);
  return status;
}
async function acknowledge(account: string, row: PurchaseProof, current?: () => boolean, sameLogin?: LoginCheck) {
  if (!proof(row)) throw new Error('invalid_purchase_proof');
  const data = await request(account, { action: 'claim', signedTransaction: row.signedTransaction }, current, sameLogin);
  if (!['bound','already_bound'].includes(data?.status) || data.environment !== 'Production' || data.transactionId !== row.transactionId) throw new Error('verification_unconfirmed');
  await sameAccount(account, sameLogin);
  if (current && !current()) throw Error('recovery_stopped');
  const result = await native.productionFinish({ accountToken: account, transactionId: row.transactionId });
  if (result?.transactionId !== row.transactionId || !['finished','not_pending'].includes(result.status)) {
    throw Error('finish_unconfirmed');
  }
  // The server verified the receipt. Only remember a finish observed
  // by this bridge, so a missing queue item can reappear on a later scan.
  if (result.status === 'not_pending') return;
  for (const remember of finished) remember(account, row.transactionId);
}
type DisplayedAccess = Readonly<{ plan: CustomerPlan; shared: boolean; balanceDay?: string; balanceLimit?: number }>;
function requireCheckout(status: Extract<CustomerBillingStatus, { enabled: true }>, displayed: DailyAskLimits, access?: DisplayedAccess) {
  if (status.balanceConflict) throw Error('checkout_balance_unconfirmed');
  if (!status.checkoutEnabled) throw new Error('checkout_paused');
  if (status.reviewUnavailable) throw Error('review_unavailable');
  if (status.review) throw Error('checkout_review');
  if (access && (status.plan !== access.plan || (status.askAllowance?.viaFamily === true) !== access.shared)) {
    throw Error('checkout_access_changed');
  }
  const caps = status.dailyAsk;
  if (!caps || !validLimits(displayed) || caps.free !== displayed.free ||
      caps.personal_plus !== displayed.personal_plus || caps.family !== displayed.family) {
    throw Error('checkout_terms_changed');
  }
  // The balance is optional. Once shown, its date and cap must still
  // match the offer. Spending a request in a second login remains valid.
  if (access && (access.balanceDay !== undefined || access.balanceLimit !== undefined)) {
    const balance = status.askAllowance;
    if (!balance || balance.day !== access.balanceDay || balance.limit !== access.balanceLimit ||
        balance.day !== new Date().toISOString().slice(0, 10) ||
        balance.limit !== caps[access.shared ? 'personal_plus' : access.plan]) {
      throw Error('checkout_balance_unconfirmed');
    }
  }
}
export async function purchaseCustomerMembership(productId: string, displayed: DailyAskLimits, quoteOwner?: string, quoteCurrent: () => boolean = () => true, shown?: AppleProduct, displayedAccess?: DisplayedAccess): Promise<'verified'|'cancelled'|'pending'> {
  if (!product.test(productId) || busy) throw new Error('purchase_unavailable');
  // Snapshot only the fields used by the native comparison before any await.
  const access = displayedAccess && { ...displayedAccess };
  const displayedQuote = shown && JSON.stringify({
    id: shown.id, price: shown.price, eligibleForIntro: shown.eligibleForIntro,
    introOfferPresent: shown.introOfferPresent, introOfferIsFreeTrial: shown.introOfferIsFreeTrial,
    trialValue: shown.trialValue, trialUnit: shown.trialUnit, trialPeriodCount: shown.trialPeriodCount,
    introMode: shown.introMode, introPrice: shown.introPrice, introValue: shown.introValue,
    introUnit: shown.introUnit, introPeriodCount: shown.introPeriodCount,
  });
  busy = true;
  try {
    const origin = await session();
    const account = origin.user.id;
    const startToken = origin.access_token;
    if (quoteOwner !== undefined && account !== quoteOwner) throw new Error('account_changed');
    if (!quoteCurrent()) throw Error('quote_unavailable');
    // Recheck even if the app rendered an enabled button before a pause.
    requireCheckout(await requireEnabled(account), displayed, access);
    // Another device or an earlier install may have no local reminder.
    // Do not start a second sheet or silently submit a receipt on this tap.
    const revision = transactionRevision;
    const rows = await readUnfinished(account).catch(() => null);
    await sameAccount(account);
    if (!rows || rows.length || revision !== transactionRevision) throw Error('receipt_check_required');
    // The queue read can outlive the user's session or a checkout pause.
    const status = await requireEnabled(account);
    requireCheckout(status, displayed, access);
    if (!quoteCurrent()) throw Error('quote_unavailable');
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
      // An Apple signal during status or storage work makes the empty
      // queue snapshot stale. Let the waiting recovery scan run first.
      if (revision !== transactionRevision) throw Error('receipt_check_required');
      // Secure storage can suspend while the phone locks. When a displayed
      // membership is supplied, verify it again after the durable write.
      if (access) {
        if (!quoteCurrent()) throw Error('quote_unavailable');
        const latest = await requireEnabled(account);
        if (latest.reviewUnavailable || !latest.review) throw Error('review_unavailable');
        if (latest.review.id !== review.id || latest.review.outcome !== 'unconfirmed' ||
            latest.review.target !== target) throw Error('checkout_review');
        requireCheckout({ ...latest, review: undefined }, displayed, access);
        if (revision !== transactionRevision) throw Error('receipt_check_required');
      }
      // The same account can sign back in during a suspended checkout.
      // A changed credential requires a fresh tap, even after token refresh.
      // Keep this check before handoff only so receipt recovery can continue.
      if (access) {
        const now = await sameAccount(account);
        if (!startToken || now.access_token !== startToken) throw Error('account_changed');
        if (revision !== transactionRevision) throw Error('receipt_check_required');
      }
      // Last synchronous check before handoff. Once Apple owns the sheet,
      // visibility changes must never interrupt receipt recovery.
      if (!quoteCurrent()) throw Error('quote_unavailable');
    } catch (error) {
      // We have not handed off to StoreKit. Retire only this attempt.
      await withReview(() => clearReview(key, review.id)).catch(() => {});
      throw error;
    }
    const result = await native.productionPurchase({ productId, accountToken: account, ...(displayedQuote ? { displayedQuote } : {}) });
    if (result.status === 'interrupted' || result.status === 'quote_changed' || result.status === 'checkout_not_started') {
      // Native preflight stopped before presenting the Apple sheet.
      await withReview(() => clearReview(key, review.id)).catch(() => { throw Error('review_update_failed'); });
      await sameAccount(account);
      if (result.status === 'checkout_not_started') throw Error('checkout_not_started');
      throw Error(result.status === 'quote_changed' ? 'quote_changed' : 'checkout_interrupted');
    }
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
  } finally { sheetOpen = false; releaseBilling(); }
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
  } finally { releaseBilling(); }
}
export async function restoreCustomerMembership(explicitRestore: boolean): Promise<{ verified: number; unresolved: number }> {
  if (busy) throw new Error('purchase_busy');
  busy = true;
  try {
    const origin = await session();
    const account = origin.user.id;
    const sameLogin = trackLogin(origin);
    try {
      await requireEnabled(account, undefined, sameLogin);
    } catch (error) {
      await sameAccount(account, sameLogin);
      throw error;
    }
    await sameAccount(account, sameLogin);
    // A user-requested Apple prompt can take longer than a passive local read.
    const result = explicitRestore
      ? await native.productionRestore({ accountToken: account })
      : await bounded(native.productionTransactions({ accountToken: account }));
    await sameAccount(account, sameLogin);
    return await reconcileReceipts(account, result.transactions, sameLogin);
  } finally { releaseBilling(); }
}

async function reconcileReceipts(account: string, rows: PurchaseProof[], sameLogin: LoginCheck, automatic?: {
  current: () => boolean; completed: Set<string>;
}) {
  if (!Array.isArray(rows) || rows.length > 100) throw Error('invalid_restore_result');
  // Inspect the entire batch before submitting anything. A conflicting
  // duplicate must never be finished just because it came second.
  const unique = new Map<string, PurchaseProof | null>();
  let verified = 0, unresolved = 0;
  for (const row of rows) {
    if (!row || typeof row.transactionId !== 'string' || !/^\d{1,30}$/.test(row.transactionId)) {
      unresolved++;
      continue;
    }
    const prior = unique.get(row.transactionId);
    unique.set(row.transactionId, proof(row) && (prior === undefined || prior?.signedTransaction === row.signedTransaction) ? row : null);
  }
  let timedOut = false;
  for (const [id, row] of unique) {
    if (!row || timedOut) { unresolved++; continue; }
    if (automatic && (!automatic.current() || automatic.completed.has(id))) continue;
    // Do not finish an old scan under a replacement login or submit its
    // remaining rows. A fresh foreground scan can confirm the queue again.
    await sameAccount(account, sameLogin);
    try {
      await acknowledge(account, row, automatic?.current, sameLogin);
      verified++;
    } catch (error) {
      unresolved++;
      if (error instanceof Error && error.message === 'account_changed') throw error;
      if (error instanceof Error && error.message === 'billing_timeout') timedOut = true;
    }
  }
  // Even empty results and a final acknowledgement must belong to this login.
  await sameAccount(account, sameLogin);
  return { verified, unresolved };
}

// The native event carries no authority. Read only verified unfinished rows
// for the current account. Never open the sheet or request an Apple sync.
export function watchCustomerRecovery(account: string): () => void {
  if (Capacitor.getPlatform() !== 'ios' || !uuid(account)) return () => {};
  let active = true, scanning = false, queued = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let handle: { remove: () => Promise<void> } | undefined;
  const completed = new Set<string>();
  const current = () => active && document.visibilityState === 'visible';
  const remember = (owner: string, id: string) => {
    if (owner !== account) return;
    completed.add(id);
    if (completed.size > 100) completed.delete(completed.values().next().value!);
  };
  function wake() {
    if (!current()) return;
    if (scanning) { queued = true; return; }
    if (busy) { idle.add(wake); return; }
    if (timer === undefined) timer = setTimeout(scan, 200);
  }
  async function scan() {
    timer = undefined;
    if (!current()) return;
    if (busy) { idle.add(wake); return; }
    scanning = true;
    let sameLogin: ReturnType<typeof trackLogin> | undefined;
    try {
      sameLogin = trackLogin(await sameAccount(account));
      if (!current()) return;
      await requireEnabled(account, current, sameLogin);
      if (!current()) return;
      if (!sameLogin(await sameAccount(account)) || !current()) return;
      if (busy) { idle.add(wake); return; }
      // A native change while reading or verifying the queue supersedes
      // this snapshot. Its event also queues a fresh scan.
      const revision = transactionRevision;
      const snapshotCurrent = () => current() && revision === transactionRevision;
      const rows = await readUnfinished(account);
      if (!sameLogin(await sameAccount(account)) || !current()) return;
      if (busy) { idle.add(wake); return; }
      // Manual operations take priority until actual verification starts.
      if (rows.length && snapshotCurrent()) {
        busy = true;
        try { await reconcileReceipts(account, rows, sameLogin, { current: snapshotCurrent, completed }); }
        finally { releaseBilling(); }
      }
    } catch {
      // Recheck the screen on failure too. Otherwise a stale checkout
      // button can remain visible after a pause or an outage.
    } finally {
      scanning = false;
      if (queued) { queued = false; wake(); }
    }
    if (!current()) return;
    try {
      if (!sameLogin || !sameLogin(await sameAccount(account))) return;
    } catch { return; }
    if (current()) for (const listener of refresh) listener();
  }
  // If the native bridge is temporarily unavailable, retry only on an
  // actual foreground or online event. Never retry an explicit disable.
  let starting = false, enabled = false;
  function resume() {
    if (!current()) return;
    if (enabled) wake();
    if (!handle && !starting) void connect();
  }
  function detach() {
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('online', resume);
  }
  async function connect() {
    starting = true;
    try {
      if (!enabled) {
        const status = await bounded(native.productionCheckoutStatus());
        if (!active) return;
        if (status.enabled !== true) { detach(); return; }
        enabled = true;
        finished.add(remember);
        wake();
      }
      // A listener registration can hang independently of the native
      // capability probe. Retire its callback on timeout; remove the handle
      // if it eventually arrives. Retry only at the next lifecycle event.
      let valid = true;
      const pending = native.addListener('transactionsChanged', () => {
        if (!active || !valid) return;
        transactionRevision++;
        wake();
      });
      let registration: Awaited<typeof pending>;
      try {
        registration = await bounded(pending);
      } catch {
        valid = false;
        void pending.then(registration => registration.remove()).catch(() => {});
        return;
      }
      if (!active) {
        valid = false;
        await registration.remove();
      } else handle = registration;
    } catch {
      // Keep foreground recovery available. A failed registration does
      // not invalidate an already confirmed native capability.
    } finally {
      starting = false;
    }
  }
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('online', resume);
  void connect();
  return () => {
    active = false;
    if (timer !== undefined) clearTimeout(timer);
    idle.delete(wake);
    finished.delete(remember);
    detach();
    void handle?.remove().catch(() => {});
    handle = undefined;
  };
}

export type CustomerFamilySeat = {invitation_id:string;family_id:string;purchaser_id:string;recipient_id:string;state:'pending'|'accepted';expires_at:string};
export async function listCustomerFamilySeats(): Promise<CustomerFamilySeat[]> {
  const origin = await session();
  const account = origin.user.id;
  const sameLogin = trackLogin(origin);
  if (!await familyStatus(account, sameLogin)) throw Error('billing_disabled');
  return readSeats(account, sameLogin);
}
// Require a calendar date and an explicit UTC offset. Date.parse alone can
// roll February 29 into March or interpret a zone-less value in local time.
function invitationTime(value: unknown): boolean {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(value)) return false;
  const day = value.slice(0, 10);
  return Number.isFinite(Date.parse(value)) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day;
}
async function readSeats(account: string, sameLogin: LoginCheck) {
  const data=await request(account,{action:'family_list'},undefined,sameLogin);
  if(data?.status!=='ok'||!Array.isArray(data.result)||data.result.length>10)throw Error('family_seats_unavailable');
  const rows:unknown[]=data.result;
  const seen = new Set<string>();
  return rows.map(row=>{
    if(!row||typeof row!=='object')throw Error('invalid_seat');
    const r=row as CustomerFamilySeat;
    if(![r.invitation_id,r.family_id,r.purchaser_id,r.recipient_id].every(uuid)||
      (r.purchaser_id!==account&&r.recipient_id!==account)||!['pending','accepted'].includes(r.state)||
      !invitationTime(r.expires_at))throw Error('invalid_seat');
    const key = r.invitation_id.toLowerCase();
    if (seen.has(key) || r.purchaser_id.toLowerCase() === r.recipient_id.toLowerCase()) throw Error('invalid_seat');
    seen.add(key);
    const { invitation_id, family_id, purchaser_id, recipient_id, state, expires_at } = r;
    return { invitation_id, family_id, purchaser_id, recipient_id, state, expires_at };
  });
}
export async function manageCustomerFamilySeat(action:Exclude<FamilySeatAction,{action:'family_list'}>, account:string, expiresAt?:number):Promise<boolean>{
  const status = await familyStatus(account);
  if (!status) throw Error('billing_disabled');
  if(action.action==='family_invite'){
    if(!uuid(action.familyId)||!uuid(action.recipientId)||action.recipientId===account)throw Error('invalid_seat_request');
  }else if(!uuid(action.invitationId))throw Error('invalid_seat_request');
  // The status and session reads may outlast an invitation. Keep this UI
  // deadline out of the payload. The service still decides eligibility.
  const open = action.action === 'family_accept' && expiresAt !== undefined
    ? () => Number.isFinite(expiresAt) && Date.now() < expiresAt : undefined;
  const data=await request(account,action,open,status.sameLogin);
  if(data?.status!=='ok')throw Error('family_seats_unavailable');
  if (action.action==='family_invite') {
    if (data.result === null) return false;
    if (uuid(data.result)) return true;
    throw Error('invalid_invitation');
  }
  if (typeof data.result !== 'boolean') throw Error('invalid_seat_response');
  return data.result;
}

const reviewStates = ['not_requested', 'pending', 'approved', 'declined', 'withdrawn', 'expired'] as const;
export type FamilyReview = { membership_id: string; state: typeof reviewStates[number] };

// Sharing is available while purchases are paused. Reading the Family panel must
// never inspect the payment queue or clear a purchase under review.
async function familyStatus(account: string, original?: LoginCheck) {
  if (Capacitor.getPlatform() !== 'ios') return null;
  // A replacement login can occur while the native availability check is
  // outstanding. Match the original login before dispatch and on return.
  const sameLogin = original ?? trackLogin(await sameAccount(account));
  if ((await bounded(native.productionCheckoutStatus())).enabled !== true) return null;
  const data = await request(account, { action: 'status', termsVersion: 1 }, undefined, sameLogin);
  if (data?.status === 'disabled') return null;
  if (data?.status !== 'available' || typeof data.checkoutEnabled !== 'boolean' ||
      !['free', 'personal_plus', 'family'].includes(data.plan)) throw Error('plan_unavailable');
  if (!sameLogin(await sameAccount(account))) throw Error('account_changed');
  return { plan: data.plan as CustomerPlan, sameLogin };
}

export async function loadFamilySharing(account: string) {
  const status = await familyStatus(account);
  if (!status) return null;
  const { plan, sameLogin } = status;
  // The seat request verifies the original login. Do not start the
  // separate eligibility read under a replacement session while it waits.
  const seats = await readSeats(account, sameLogin);
  await sameAccount(account, sameLogin);
  const response = await bounded(Promise.resolve(supabase.rpc('get_my_family_adult_review')));
  if (!sameLogin(await sameAccount(account))) throw Error('account_changed');
  const review = response.data as FamilyReview;
  if (response.error || !uuid(review?.membership_id) || !reviewStates.includes(review.state))
    throw Error('review_unavailable');
  return { plan, seats, review: { membership_id: review.membership_id, state: review.state } };
}

export async function updateFamilyReview(account: string, membership: string, action: 'request' | 'withdraw') {
  if (!uuid(membership)) throw Error('review_unavailable');
  const status = await familyStatus(account);
  if (!status) throw Error('review_unavailable');
  await sameAccount(account, status.sameLogin);
  // Send only the membership seen on screen. The server binds it to the active caller.
  const method = action === 'request' ? 'request_family_adult_review' : 'withdraw_family_adult_review';
  const { data, error } = await bounded(Promise.resolve(supabase.rpc(method, { p_membership: membership })));
  await sameAccount(account, status.sameLogin);
  if (error || typeof data !== 'boolean') throw Error('review_unavailable');
  return data;
}
