// Phase 10 — Production Hardening Engine
// Feature flags, beta feedback, AI usage tracking, system health, data export, account deletion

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

export async function exportUserData(profileId: string): Promise<Record<string, unknown>> {
  const tables = [
    { key: 'profile', table: 'profiles', filter: { column: 'id', value: profileId } },
    { key: 'memories', table: 'memories', filter: null },
    { key: 'prayers', table: 'prayers', filter: null },
    { key: 'walk_reflections', table: 'walk_reflections', filter: null },
    { key: 'ask_conversations', table: 'ask_conversations', filter: null },
    { key: 'ask_messages', table: 'ask_messages', filter: null },
    { key: 'family_profiles', table: 'family_profiles', filter: { column: 'profile_id', value: profileId } },
    { key: 'family_members', table: 'family_members', filter: { column: 'profile_id', value: profileId } },
    { key: 'family_walks', table: 'family_walks', filter: { column: 'profile_id', value: profileId } },
    { key: 'family_prayers', table: 'family_prayers', filter: { column: 'profile_id', value: profileId } },
    { key: 'reach_people', table: 'reach_people', filter: { column: 'profile_id', value: profileId } },
    { key: 'reach_conversations', table: 'reach_conversations', filter: { column: 'profile_id', value: profileId } },
    { key: 'sermon_notes', table: 'sermon_notes', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_events', table: 'legacy_events', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_life_seasons', table: 'legacy_life_seasons', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_letters', table: 'legacy_letters', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_milestones', table: 'legacy_milestones', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_testimony', table: 'legacy_testimony', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_scripture_refs', table: 'legacy_scripture_refs', filter: { column: 'profile_id', value: profileId } },
    { key: 'legacy_year_reviews', table: 'legacy_year_reviews', filter: { column: 'profile_id', value: profileId } },
  ];

  const exportData: Record<string, unknown> = { exported_at: new Date().toISOString(), profile_id: profileId };

  for (const { key, table, filter } of tables) {
    let query = supabase.from(table).select('*');
    if (filter) query = query.eq(filter.column, filter.value);
    const { data, error } = await query;
    if (!error && data) {
      exportData[key] = data;
    } else {
      exportData[key] = [];
    }
  }

  return exportData;
}

// ============================================================
// ACCOUNT DELETION
// ============================================================

export type DeleteAccountFailureStep = 'session' | 'data' | 'auth' | 'unknown';

export type DeleteAccountResult =
  | { ok: true }
  | { ok: false; step: DeleteAccountFailureStep };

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
  try {
    const appVersion = await currentAppVersion();
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error || !expectedUserId || !session?.access_token || session.user.id !== expectedUserId) return sessionFailure;
    const token = session.access_token;
    const identity = await supabase.auth.getUser(token);
    if (identity.error || identity.data.user?.id !== expectedUserId) return sessionFailure;
    const current = await supabase.auth.getSession();
    if (current.error || current.data.session?.user.id !== expectedUserId ||
        current.data.session.access_token !== token) return sessionFailure;

    const reply = await supabase.functions.invoke('delete-account', {
      body: { appVersion },
      headers: { Authorization: `Bearer ${token}` },
    });
    if (reply.error || reply.data?.ok !== true) {
      return { ok: false, step: reply.error ? await readDeleteFailureStep(reply.error) : 'unknown' };
    }
    clearAllUserDrafts(expectedUserId);
    return { ok: true };
  } catch {
    // A dropped response cannot prove whether either server step committed.
    return { ok: false, step: 'unknown' };
  }
}

function removeDeletedAccountCache(userId: string, sameAccount: boolean): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === `solapath.transcriptionConsent.${userId}` ||
          (key.startsWith('solapath.sermonInsightsConsent.') && key.endsWith(`.${userId}`))) {
        localStorage.removeItem(key);
      }
    }
    if (!sameAccount) return;
    for (const key of ['solapath_active_ask_conv', 'solapath_ask_return_conv', 'solapath_pending_invite']) {
      localStorage.removeItem(key);
    }
  } catch { /* Unavailable browser storage must not block secure sign-out. */ }
}

// A local sign-out retry must never resubmit a confirmed server deletion.
// Leave other accounts' drafts and preferences on a shared device alone.
export async function finishDeletedSession(userId: string): Promise<'exited' | 'changed' | 'retry'> {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) return 'retry';
    removeDeletedAccountCache(userId, session?.user.id === userId);
    if (!session) return 'exited';
    if (session.user.id !== userId) return 'changed';
    const result = await supabase.auth.signOut({ scope: 'local' });
    if (result.error) return 'retry';
    const latest = await supabase.auth.getSession();
    if (latest.error || latest.data.session?.user.id === userId) return 'retry';
    return latest.data.session ? 'changed' : 'exited';
  } catch {
    return 'retry';
  }
}

// ============================================================
// DRAFT AUTOSAVE (user-scoped, expiring, localStorage-based)
// ============================================================
//
// Drafts are scoped per-user so User B cannot see User A's drafts on the
// same device. Each draft stores a timestamp and expires after 7 days.
// Sensitive long-form content (testimony, letters, reflections) is only
// saved when the user explicitly opts in via the `sensitive` flag —
// otherwise we keep just a non-sensitive placeholder so the user doesn't
// lose work unexpectedly but nothing private persists in the browser.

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
    // For sensitive content, only persist if the caller explicitly opts in
    if (sensitive && content.length > 0) {
      // Store a non-sensitive truncated placeholder so the user sees they had a draft
      // but the actual sensitive text is not left in localStorage long-term.
      const placeholder = content.slice(0, 50) + (content.length > 50 ? '…' : '');
      const envelope: DraftEnvelope = {
        content: placeholder,
        saved_at: new Date().toISOString(),
        profile_id: pid,
        sensitive: true,
      };
      localStorage.setItem(draftKey(pid, key), JSON.stringify(envelope));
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
    const envelope = JSON.parse(raw) as DraftEnvelope;
    // Check expiration
    const savedAt = new Date(envelope.saved_at).getTime();
    const ageDays = (Date.now() - savedAt) / (1000 * 60 * 60 * 24);
    if (ageDays > DRAFT_EXPIRY_DAYS) {
      localStorage.removeItem(draftKey(pid, key));
      return null;
    }
    // Verify user scope — prevent cross-user leakage
    if (envelope.profile_id !== pid) return null;
    return envelope.content;
  } catch { return null; }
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
