// Phase 10 — Production Hardening Engine
// Feature flags, beta feedback, AI usage tracking, system health, data export, account deletion

import { Capacitor } from '@capacitor/core';
import { checkedSessionRead, closedAccountStorage } from '@/lib/secureStorage';
import { withSermonAccountErasure, SermonAccountErasureError } from '@/lib/sermonAccountErasure';
import { clearClosedRecovery } from '@/lib/transcriptionRecoveryJournal';
import { clearClosedAccountCleanup } from '@/lib/transcriptionCleanupQueue';
import { supabase } from '@/lib/supabase';
import type {
  FeatureFlag, BetaFeedback, AiUsageRecord, SystemVersion,
  AuditEntry, RateLimitBucket, FeatureFlagKey,
} from '@/lib/productionTypes';

// ============================================================
// FEATURE FLAGS
// ============================================================

export async function getFeatureFlags(): Promise<FeatureFlag[]> {
  const { data, error } = await supabase
    .from('feature_flags')
    .select('*')
    .order('flag_key');
  if (error) { console.error('[productionEngine] getFeatureFlags', error); return []; }
  return (data || []) as FeatureFlag[];
}

export async function getFeatureFlag(key: FeatureFlagKey | string): Promise<FeatureFlag | null> {
  const { data, error } = await supabase
    .from('feature_flags')
    .select('*')
    .eq('flag_key', key)
    .maybeSingle();
  if (error) { console.error('[productionEngine] getFeatureFlag', error); return null; }
  return data as FeatureFlag | null;
}

export async function isFeatureEnabled(key: FeatureFlagKey | string): Promise<boolean> {
  const flag = await getFeatureFlag(key);
  return flag ? flag.is_enabled : true;
}

export async function setFeatureFlag(key: string, enabled: boolean): Promise<boolean> {
  const { error } = await supabase
    .from('feature_flags')
    .update({ is_enabled: enabled, updated_at: new Date().toISOString() })
    .eq('flag_key', key);
  if (error) { console.error('[productionEngine] setFeatureFlag', error); return false; }
  return true;
}

export async function triggerKillSwitch(key: string): Promise<boolean> {
  return setFeatureFlag(key, false);
}

export async function resetKillSwitch(key: string): Promise<boolean> {
  return setFeatureFlag(key, true);
}

// ============================================================
// BETA FEEDBACK
// ============================================================

export async function submitFeedback(
  feedbackType: string,
  description: string,
  options?: { profileId?: string; screenContext?: string; includeHistory?: boolean },
): Promise<BetaFeedback | null> {
  const { data, error } = await supabase
    .from('beta_feedback')
    .insert({
      profile_id: options?.profileId ?? null,
      feedback_type: feedbackType,
      description,
      screen_context: options?.screenContext ?? null,
      include_history: options?.includeHistory ?? false,
    })
    .select('*')
    .single();
  if (error) { console.error('[productionEngine] submitFeedback', error); return null; }
  return data as BetaFeedback;
}

export async function getFeedback(): Promise<BetaFeedback[]> {
  const { data, error } = await supabase
    .from('beta_feedback')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) { console.error('[productionEngine] getFeedback', error); return []; }
  return (data || []) as BetaFeedback[];
}

export async function updateFeedbackStatus(id: string, status: string): Promise<boolean> {
  const { error } = await supabase
    .from('beta_feedback')
    .update({ status })
    .eq('id', id);
  if (error) { console.error('[productionEngine] updateFeedbackStatus', error); return false; }
  return true;
}

// ============================================================
// AI USAGE TRACKING
// ============================================================

export async function getAiUsageStats(): Promise<{
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;
  failureRate: number;
  avgLatency: number;
  byModel: Array<{ model: string; count: number; cost: number }>;
  recent: AiUsageRecord[];
}> {
  const { data, error } = await supabase
    .from('ai_usage_log')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) { console.error('[productionEngine] getAiUsageStats', error); return { totalRequests: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, failureRate: 0, avgLatency: 0, byModel: [], recent: [] }; }
  const records = (data || []) as AiUsageRecord[];
  const totalRequests = records.length;
  const failures = records.filter(r => !r.success).length;
  const totalInputTokens = records.reduce((sum, r) => sum + (r.input_tokens || 0), 0);
  const totalOutputTokens = records.reduce((sum, r) => sum + (r.output_tokens || 0), 0);
  const totalCost = records.reduce((sum, r) => sum + (r.estimated_cost || 0), 0);
  const avgLatency = totalRequests > 0 ? records.reduce((sum, r) => sum + (r.latency_ms || 0), 0) / totalRequests : 0;
  const modelMap = new Map<string, { count: number; cost: number }>();
  for (const r of records) {
    const key = r.model || 'unknown';
    const existing = modelMap.get(key) || { count: 0, cost: 0 };
    existing.count += 1;
    existing.cost += r.estimated_cost || 0;
    modelMap.set(key, existing);
  }
  return {
    totalRequests,
    totalInputTokens,
    totalOutputTokens,
    totalCost,
    failureRate: totalRequests > 0 ? failures / totalRequests : 0,
    avgLatency,
    byModel: Array.from(modelMap.entries()).map(([model, v]) => ({ model, ...v })),
    recent: records.slice(0, 20),
  };
}

// ============================================================
// SYSTEM HEALTH
// ============================================================

export async function getSystemVersions(): Promise<SystemVersion[]> {
  const { data, error } = await supabase
    .from('system_versions')
    .select('*')
    .order('component');
  if (error) { console.error('[productionEngine] getSystemVersions', error); return []; }
  return (data || []) as SystemVersion[];
}

export async function getAuditTrail(limit = 50): Promise<AuditEntry[]> {
  const { data, error } = await supabase
    .from('audit_trail')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) { console.error('[productionEngine] getAuditTrail', error); return []; }
  return (data || []) as AuditEntry[];
}

export async function getRateLimitBuckets(): Promise<RateLimitBucket[]> {
  const { data, error } = await supabase
    .from('rate_limit_buckets')
    .select('*')
    .order('updated_at', { ascending: false });
  if (error) { console.error('[productionEngine] getRateLimitBuckets', error); return []; }
  return (data || []) as RateLimitBucket[];
}

export async function checkDatabaseHealth(): Promise<{ healthy: boolean; tableCount: number; latencyMs: number }> {
  const start = Date.now();
  const { error } = await supabase.from('app_settings').select('id').limit(1);
  const latencyMs = Date.now() - start;
  return { healthy: !error, tableCount: 0, latencyMs };
}

// ============================================================
// DATA EXPORT
// ============================================================

export { exportUserData } from '@/lib/dataExport';

// ============================================================
// ACCOUNT DELETION
// ============================================================

export type DeleteAccountFailureStep = 'session' | 'device' | 'data' | 'auth' | 'unknown';

export type DeleteAccountResult =
  | { ok: true }
  | { ok: false; step: DeleteAccountFailureStep };

// Only the successful server response can authorize removal of a reminder.
// Local retries never need a token or another deletion request.
let confirmedClosure: string | null = null;
let deletingAccount = false;
let recovering: Promise<'ready' | 'retry'> | null = null;
const useClosureRecord = () => Capacitor.getPlatform() === 'ios';

async function readDeleteFailureStep(error: unknown): Promise<DeleteAccountFailureStep> {
  const response = (error as { context?: Response } | null)?.context;
  if (!response || typeof response.json !== 'function') return 'unknown';
  try {
    const body = await response.json();
    if (body?.step === 'data' || body?.step === 'auth') return body.step;
  } catch {
    return 'unknown';
  }
  return 'unknown';
}

async function currentAppVersion(): Promise<string> {
  try {
    const { App: CapApp } = await import('@capacitor/app');
    const info = await CapApp.getInfo();
    return `${info.version} (${info.build})`;
  } catch {
    return 'unknown';
  }
}

// The confirmation belongs to the account shown on screen. Never let a later
// session supply a different user's bearer. Only the server selects the target.
export async function deleteAccount(expectedUserId: string): Promise<DeleteAccountResult> {
  const sessionFailure = { ok: false, step: 'session' } as const;
  if (deletingAccount || recovering || confirmedClosure) return sessionFailure;
  deletingAccount = true;
  try {
    // Never replace a different account's unfinished work.
    if (useClosureRecord() && await closedAccountStorage.read() !== null) return sessionFailure;
    const appVersion = await currentAppVersion();
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !expectedUserId || !session?.access_token || session.user.id !== expectedUserId) return sessionFailure;
    const token = session.access_token;
    const identity = await supabase.auth.getUser(token);
    if (identity.error || identity.data.user?.id !== expectedUserId) return sessionFailure;
    const current = await supabase.auth.getSession();
    if (current.error || current.data.session?.user.id !== expectedUserId ||
        current.data.session.access_token !== token) return sessionFailure;

    return await withSermonAccountErasure(expectedUserId, token, async (): Promise<DeleteAccountResult> => {
      // The coordinator has just revalidated the exact original session.
      const reply = await supabase.functions.invoke('delete-account', {
        body: { appVersion },
        headers: { Authorization: `Bearer ${token}` },
      });
      if (reply.error || reply.data?.ok !== true) {
        return { ok: false, step: reply.error ? await readDeleteFailureStep(reply.error) : 'unknown' };
      }
      confirmedClosure = expectedUserId;
      if (useClosureRecord()) {
        try { await closedAccountStorage.record(expectedUserId); }
        catch {
          // The server already succeeded. Do not report a failed deletion or
          // invite a second request. Try the device work immediately instead.
          try {
            const { forgetDeletedCheckoutReview } = await import('./customerAppleSubscriptions');
            await forgetDeletedCheckoutReview(expectedUserId);
          } catch { /* finishDeletedSession retries while this process lives. */ }
        }
      }
      clearAllUserDrafts(expectedUserId);
      return { ok: true };
    });
  } catch (error) {
    if (error instanceof SermonAccountErasureError) return { ok: false, step: 'device' };
    // A dropped response cannot prove whether either server step committed.
    return { ok: false, step: 'unknown' };
  } finally {
    deletingAccount = false;
  }
}

function removeDeletedAccountCache(userId: string, sameAccount: boolean): void {
  // Only the confirmed closure path requires proof of removal. Other draft
  // housekeeping remains best effort. Keep the marker until every key is gone.
  const storage = {
    getItem: (key: string) => localStorage.getItem(key),
    setItem: (key: string, value: string) => localStorage.setItem(key, value),
    removeItem(key: string) {
      localStorage.removeItem(key);
      if (localStorage.getItem(key) !== null) throw Error('cleanup_pending');
    },
  };
  clearClosedAccountCleanup(storage, userId);
  clearClosedRecovery(storage, userId);
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(`theway_draft_${userId}_`) ||
        key === `solapath.transcriptionConsent.${userId}` ||
        (key.startsWith('solapath.sermonInsightsConsent.') && key.endsWith(`.${userId}`))) {
      storage.removeItem(key);
    }
  }
  if (!sameAccount) return;
  for (const key of ['solapath_active_ask_conv', 'solapath_ask_return_conv', 'solapath_pending_invite']) {
    storage.removeItem(key);
  }
}

// A local sign-out retry must never resubmit a confirmed server deletion.
// Leave other accounts' drafts and preferences on a shared device alone.
export async function finishDeletedSession(userId: string): Promise<'exited' | 'changed' | 'retry'> {
  try {
    if (confirmedClosure !== userId) return 'retry';
    const { forgetDeletedCheckoutReview } = await import('./customerAppleSubscriptions');
    await forgetDeletedCheckoutReview(userId);
    // Recheck the session after storage work. The active user may have changed.
    const { data: { session }, error } = await checkedSessionRead(() => supabase.auth.getSession());
    if (error) return 'retry';
    removeDeletedAccountCache(userId, session?.user.id === userId);
    let remaining = session;
    if (session?.user.id === userId) {
      const result = await supabase.auth.signOut({ scope: 'local' });
      if (result.error) return 'retry';
      const latest = await checkedSessionRead(() => supabase.auth.getSession());
      if (latest.error || latest.data.session?.user.id === userId) return 'retry';
      remaining = latest.data.session;
    }
    if (useClosureRecord()) await closedAccountStorage.complete(userId);
    confirmedClosure = null;
    return remaining ? 'changed' : 'exited';
  } catch {
    return 'retry';
  }
}

// Startup can resume local work only. Do not infer deletion from a missing
// session or an interrupted network request. Coalesce React remounts.
export function resumeDeletedSession(): Promise<'ready' | 'retry'> {
  if (recovering) return recovering;
  if (!useClosureRecord()) return Promise.resolve('ready');
  recovering = (async (): Promise<'ready' | 'retry'> => {
    try {
      if (deletingAccount) return 'retry';
      const owner = confirmedClosure ?? await closedAccountStorage.read();
      if (!owner) return 'ready';
      confirmedClosure = owner;
      return await finishDeletedSession(owner) === 'retry' ? 'retry' : 'ready';
    } catch { return 'retry'; }
  })().finally(() => { recovering = null; });
  return recovering;
}

// ============================================================
// DRAFT AUTOSAVE (user-scoped, expiring, localStorage-based)
// ============================================================
//
// Drafts are scoped per-user so User B cannot see User A's drafts on the
// same device. Each draft stores a timestamp and expires after 7 days.
// Sensitive content is never persisted by this localStorage helper.
// The sensitive flag is a restriction, not consent to store private text.
// Existing sensitive prefixes are discarded when that draft is accessed.

const DRAFT_EXPIRY_DAYS = 7;

interface DraftEnvelope {
  content: string;
  saved_at: string;
  profile_id: string;
  sensitive: boolean;
}

function draftKey(profileId: string, key: string): string {
  return `theway_draft_${profileId}_${key}`;
}

export function saveDraft(key: string, content: string, options?: { profileId?: string; sensitive?: boolean }): void {
  try {
    const pid = options?.profileId || 'global';
    const sensitive = options?.sensitive ?? false;
    if (sensitive) {
      localStorage.removeItem(draftKey(pid, key));
      return;
    }
    const envelope: DraftEnvelope = {
      content,
      saved_at: new Date().toISOString(),
      profile_id: pid,
      sensitive: false,
    };
    localStorage.setItem(draftKey(pid, key), JSON.stringify(envelope));
  } catch { /* ignore storage errors */ }
}

export function loadDraft(key: string, options?: { profileId?: string }): string | null {
  try {
    const pid = options?.profileId || 'global';
    const raw = localStorage.getItem(draftKey(pid, key));
    if (!raw) return null;
    let envelope: unknown;
    try { envelope = JSON.parse(raw); }
    catch {
      localStorage.removeItem(draftKey(pid, key));
      return null;
    }
    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
      localStorage.removeItem(draftKey(pid, key));
      return null;
    }
    const draft = envelope as Partial<DraftEnvelope>;
    const savedAt = typeof draft.saved_at === 'string' ? Date.parse(draft.saved_at) : NaN;
    const age = Date.now() - savedAt;
    if (draft.profile_id !== pid || typeof draft.content !== 'string' ||
        draft.sensitive !== false || !Number.isFinite(savedAt) || age < 0 ||
        age >= DRAFT_EXPIRY_DAYS * 24 * 60 * 60 * 1000) {
      localStorage.removeItem(draftKey(pid, key));
      return null;
    }
    return draft.content;
  } catch { return null; }
}

// Only the recovered account's canonical UUID may select a lifecycle sweep.
// Global/legacy and other-account keys remain untouched.
export function sweepUserDrafts(profileId: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)) return;
  try {
    const prefix = `theway_draft_${profileId}_`;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) keys.push(key.slice(prefix.length));
    }
    for (const key of keys) loadDraft(key, { profileId });
  } catch { /* Retry on the next account/visibility lifecycle event. */ }
}

export function clearDraft(key: string, options?: { profileId?: string }): void {
  try {
    const pid = options?.profileId || 'global';
    localStorage.removeItem(draftKey(pid, key));
  } catch { /* ignore */ }
}

export function clearAllUserDrafts(profileId: string): void {
  try {
    const prefix = `theway_draft_${profileId}_`;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(prefix)) toRemove.push(k);
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch { /* ignore */ }
}

export function clearAllDrafts(): void {
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('theway_draft_')) toRemove.push(k);
    }
    for (const k of toRemove) localStorage.removeItem(k);
  } catch { /* ignore */ }
}

// ============================================================
// DUPLICATE SUBMISSION PROTECTION
// ============================================================

const submissionLocks = new Set<string>();

export function isSubmitting(key: string): boolean {
  return submissionLocks.has(key);
}

export function lockSubmission(key: string): boolean {
  if (submissionLocks.has(key)) return false;
  submissionLocks.add(key);
  return true;
}

export function unlockSubmission(key: string): void {
  submissionLocks.delete(key);
}
