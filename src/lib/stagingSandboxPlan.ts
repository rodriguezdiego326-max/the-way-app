import { supabase } from '@/lib/supabase';

export type StagingSandboxPlan = {
  plan: 'family' | 'free';
  familyAccess: boolean;
  expiresAt: string;
  evaluatedAt: string;
  deviceTestAvailable?: boolean;
};

export async function loadStagingSandboxPlan(): Promise<StagingSandboxPlan | null> {
  if (import.meta.env?.MODE !== 'staging-recovery' ||
      import.meta.env?.VITE_SUPABASE_URL !== 'https://axlfbhiedcrefyffmfvs.supabase.co') return null;
  const before = await supabase.auth.getSession();
  if (before.error || !before.data.session?.user.id) return null;
  const {data, error} = await supabase.rpc('get_my_staging_sandbox_membership')
    .abortSignal(AbortSignal.timeout(15000));
  const after = await supabase.auth.getSession();
  if (error || after.error || after.data.session?.user.id !== before.data.session.user.id ||
      !data || !['family', 'free'].includes(data.plan) || data.familyAccess !== (data.plan === 'family') ||
      !Number.isFinite(Date.parse(data.expiresAt)) || !Number.isFinite(Date.parse(data.evaluatedAt))) return null;
  const active = Date.parse(data.expiresAt) > Date.parse(data.evaluatedAt);
  if (data.familyAccess !== active) return null;
  return data as StagingSandboxPlan;
}

export async function startStagingFamilyExpiryTest(): Promise<boolean> {
  if (import.meta.env?.MODE !== 'staging-recovery' ||
      import.meta.env?.VITE_SUPABASE_URL !== 'https://axlfbhiedcrefyffmfvs.supabase.co') return false;
  const before = await supabase.auth.getSession();
  if (before.error || !before.data.session?.user.id) return false;
  const { data, error } = await supabase.rpc('start_my_staging_family_expiry_test')
    .abortSignal(AbortSignal.timeout(15000));
  const after = await supabase.auth.getSession();
  return !error && !after.error && after.data.session?.user.id === before.data.session.user.id && data === true;
}
