import { supabase } from '@/lib/supabase';

export type StagingSandboxPlan = {
  plan: 'family' | 'free';
  familyAccess: boolean;
  expiresAt: string;
  evaluatedAt: string;
  deviceTestAvailable?: boolean;
  verifiedApplePurchase?: boolean;
  renewalCheckUntil?: string | null;
};

export function stagingMembershipRecheckDelay(plan: StagingSandboxPlan) {
  const evaluatedAt = Date.parse(plan.evaluatedAt);
  if (plan.familyAccess) return Math.max(100, Date.parse(plan.expiresAt) - evaluatedAt + 150);
  if (plan.renewalCheckUntil) {
    return Math.min(2000, Math.max(100, Date.parse(plan.renewalCheckUntil) - evaluatedAt + 150));
  }
  return null;
}

export async function loadStagingSandboxPlan(timeoutMs = 15000): Promise<StagingSandboxPlan | null> {
  if (import.meta.env.MODE !== 'staging-recovery' || import.meta.env.VITE_STAGING_FAMILY_EXPIRY_TEST !== 'true') return null;
  const before = await supabase.auth.getSession();
  if (before.error || !before.data.session?.user.id) return null;
  const {data, error} = await supabase.rpc('get_my_staging_sandbox_membership')
    .abortSignal(AbortSignal.timeout(timeoutMs));
  const after = await supabase.auth.getSession();
  if (error || after.error || after.data.session?.user.id !== before.data.session.user.id ||
      !data || !['family', 'free'].includes(data.plan) || data.familyAccess !== (data.plan === 'family') ||
      !Number.isFinite(Date.parse(data.expiresAt)) || !Number.isFinite(Date.parse(data.evaluatedAt))) return null;
  const expiresAt = Date.parse(data.expiresAt);
  const evaluatedAt = Date.parse(data.evaluatedAt);
  const active = expiresAt > evaluatedAt;
  if (data.familyAccess !== active) return null;
  if (data.renewalCheckUntil != null) {
    if (typeof data.renewalCheckUntil !== 'string' || active || data.verifiedApplePurchase !== true) return null;
    const checkUntil = Date.parse(data.renewalCheckUntil);
    if (!Number.isFinite(checkUntil) || checkUntil <= evaluatedAt || checkUntil > expiresAt + 30000) return null;
  }
  return data as StagingSandboxPlan;
}

export async function startStagingFamilyExpiryTest(): Promise<boolean> {
  if (import.meta.env.MODE !== 'staging-recovery' || import.meta.env.VITE_STAGING_FAMILY_EXPIRY_TEST !== 'true') return false;
  const before = await supabase.auth.getSession();
  if (before.error || !before.data.session?.user.id) return false;
  const { data, error } = await supabase.rpc('start_my_staging_family_expiry_test')
    .abortSignal(AbortSignal.timeout(15000));
  const after = await supabase.auth.getSession();
  return !error && !after.error && after.data.session?.user.id === before.data.session.user.id && data === true;
}
