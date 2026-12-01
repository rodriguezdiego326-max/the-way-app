// Owner-only data access for the owner dashboard.
// Every read goes through a SECURITY DEFINER RPC that re-checks app-owner
// status and aal2 MFA on every call; nothing here bypasses those gates.

import { supabase } from '@/lib/supabase';

export type ComplimentaryKind = 'person' | 'church';
export type ComplimentaryStatus = 'all' | 'active' | 'inactive';

export interface ComplimentaryGrant {
  grant_id: string;
  target_id: string;
  kind: ComplimentaryKind;
  label: string;
  scope: string;
  active: boolean;
  note: string;
  updated_at: string;
  total_count: number;
}

export interface ComplimentaryPage {
  grants: ComplimentaryGrant[];
  total: number;
}

export type OwnerAccessResult =
  | { ok: true }
  | { ok: false; reason: 'signed_out' | 'not_owner' | 'mfa_required' | 'error' };

export async function verifyOwnerAccess(): Promise<OwnerAccessResult> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      return { ok: false, reason: 'signed_out' };
    }
    const { data: role } = await supabase.rpc('get_app_admin_role');
    if (role !== 'APP_OWNER') {
      return { ok: false, reason: 'not_owner' };
    }
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!aal || aal.currentLevel !== 'aal2') {
      return { ok: false, reason: 'mfa_required' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function listComplimentaryAccess(params: {
  kind: ComplimentaryKind | null;
  status: ComplimentaryStatus;
  search: string;
  limit: number;
  offset: number;
}): Promise<ComplimentaryPage> {
  const trimmed = params.search.trim();
  const { data, error } = await supabase.rpc('owner_list_complimentary_access', {
    p_kind: params.kind,
    p_status: params.status,
    p_search: trimmed ? trimmed : null,
    p_limit: params.limit,
    p_offset: params.offset,
  });
  if (error) throw error;
  const rows = (data ?? []) as ComplimentaryGrant[];
  return { grants: rows, total: rows.length ? Number(rows[0].total_count) : 0 };
}

export function onOwnerAuthInvalidated(handler: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') handler();
  });
  return () => data.subscription.unsubscribe();
}
