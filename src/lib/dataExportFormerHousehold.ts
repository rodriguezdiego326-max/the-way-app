import { supabase } from '@/lib/supabase';
import { DataExportError } from '@/lib/dataExport';
import { exportAccountDataWithCommunity } from '@/lib/dataExportCommunity';

// Opt-in v7 collector. The signed v6 entry point is unchanged.
export const FORMER_HOUSEHOLD_EXPORT_FIELDS = {
  former_household_invitation_history: {
    participant_role: 'invitation_role', issued_at: 'nullable_timestamp', accepted_at: 'nullable_timestamp',
  },
} as const;
type Row = Record<string, unknown>;
type Scope = { id: string; family_profile_id: string; role: 'OWNER' | 'ADULT' }[];
const CATEGORY = 'former_household_invitation_history';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v: Row, names: string[]) => Object.keys(v).sort().join(',') === [...names].sort().join(',');
const fail = (): never => { throw new DataExportError(); };
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const check = (signal: AbortSignal) => { if (signal.aborted) fail(); };
function timestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m || !Number.isFinite(Date.parse(value))) return false;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y > 0 && mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] && h < 24 && mi < 60 && s < 60;
}
function scope(value: unknown): Scope {
  if (!Array.isArray(value) || value.length > 1) return fail();
  return value.map(row => {
    if (!object(row) || !keys(row, ['id', 'family_profile_id', 'role']) ||
      typeof row.id !== 'string' || !UUID.test(row.id) || typeof row.family_profile_id !== 'string' ||
      !UUID.test(row.family_profile_id) || !['OWNER', 'ADULT'].includes(row.role as string)) return fail();
    return { id: row.id, family_profile_id: row.family_profile_id, role: row.role } as Scope[number];
  });
}
async function readScope(profileId: string, signal: AbortSignal): Promise<Scope> {
  check(signal);
  const { data, error, count } = await supabase.from('family_account_memberships')
    .select('id,profile_id,family_profile_id,role', { count: 'exact' }).eq('profile_id', profileId)
    .order('id', { ascending: true }).range(0, 249).abortSignal(signal);
  check(signal);
  if (error || !Array.isArray(data) || count !== data.length || data.length > 1 ||
    data.some(row => !object(row) || !keys(row, ['id', 'profile_id', 'family_profile_id', 'role']) || row.profile_id !== profileId)) return fail();
  return scope(data.map(({ id, family_profile_id, role }) => ({ id, family_profile_id, role })));
}
export async function collectFormerHouseholdInvitations(profileId: string, signal: AbortSignal, maxRows = 50000, maxBytes = 25 * 1024 * 1024) {
  try {
    check(signal);
    if (!UUID.test(profileId) || !Number.isSafeInteger(maxRows) || maxRows < 0 || maxRows > 50000 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > 25 * 1024 * 1024) fail();
    const { data, error } = await supabase.rpc('export_my_former_household_invitations_v1', {}).abortSignal(signal);
    check(signal);
    if (error || !object(data) || !keys(data, ['schema_version', 'profile_id', 'scope_memberships', 'table_counts', CATEGORY]) ||
      data.schema_version !== 1 || data.profile_id !== profileId || !object(data.table_counts) ||
      !keys(data.table_counts, [CATEGORY]) || bytes(data) > maxBytes) fail();
    const membershipScope = scope(data.scope_memberships);
    const list = data[CATEGORY], count = (data.table_counts as Row)[CATEGORY];
    if (!Array.isArray(list) || !Number.isSafeInteger(count) || count !== list.length || list.length > maxRows) fail();
    const rows: Row[] = [];
    for (const row of list as unknown[]) {
      if (!object(row) || !keys(row, Object.keys(FORMER_HOUSEHOLD_EXPORT_FIELDS[CATEGORY])) ||
        !['issuer', 'acceptor', 'both'].includes(row.participant_role as string)) fail();
      const r = row as Row;
      const issued = r.participant_role !== 'acceptor', accepted = r.participant_role !== 'issuer';
      if ((issued ? !timestamp(r.issued_at) : r.issued_at !== null) ||
        (accepted ? !timestamp(r.accepted_at) : r.accepted_at !== null)) fail();
      if (issued && accepted && Date.parse(r.accepted_at as string) < Date.parse(r.issued_at as string)) fail();
      rows.push({ participant_role: r.participant_role, issued_at: r.issued_at, accepted_at: r.accepted_at });
    }
    return { records: { [CATEGORY]: rows }, rows: rows.length, membershipScope };
  } catch { throw new DataExportError(); }
}
export async function exportAccountDataWithFormerHousehold(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  let unsubscribe: (() => void) | undefined;
  const cancel = () => controller.abort();
  try {
    if (!UUID.test(profileId) || signal?.aborted) fail();
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== profileId) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    check(controller.signal);
    const firstUser = await supabase.auth.getUser();
    check(controller.signal);
    if (firstUser.error || firstUser.data?.user?.id !== profileId) fail();
    const before = await readScope(profileId, controller.signal);
    const history = await collectFormerHouseholdInvitations(profileId, controller.signal);
    if (JSON.stringify(before) !== JSON.stringify(history.membershipScope)) fail();
    const base = await exportAccountDataWithCommunity(profileId, controller.signal);
    check(controller.signal);
    if (!object(base.export_manifest) || base.export_manifest.schema_version !== 6 ||
      base.export_manifest.community_scope !== 'requester_and_current_household_history_v1' ||
      !object(base.export_manifest.table_counts) || !Array.isArray(base.family_profiles) ||
      !Array.isArray(base.community_family_memberships) || Object.prototype.hasOwnProperty.call(base, CATEGORY)) fail();
    const manifest = base.export_manifest as Row, counts = manifest.table_counts as Row;
    if (Object.keys(counts).length !== 68 || Object.prototype.hasOwnProperty.call(counts, CATEGORY) ||
      Object.values(counts).some(n => !Number.isSafeInteger(n) || (n as number) < 0)) fail();
    const families = base.family_profiles as Row[], memberships = base.community_family_memberships as Row[];
    if (families.length !== before.length || families.some((f, i) => f.id !== before[i].family_profile_id) ||
      memberships.length !== before.length || memberships.some((m, i) => m.family_reference !== before[i].family_profile_id || m.role !== before[i].role)) fail();
    const after = await readScope(profileId, controller.signal);
    if (JSON.stringify(before) !== JSON.stringify(after)) fail();
    const lastUser = await supabase.auth.getUser();
    check(controller.signal);
    if (lastUser.error || lastUser.data?.user?.id !== profileId) fail();
    // v6 reads memberships four times; this wrapper adds two reads.
    const total = Object.values(counts).reduce<number>((n, v) => n + (v as number), history.rows) + 6 * before.length;
    if (total > 50000) fail();
    const result = { ...base, ...history.records, export_manifest: { ...manifest, schema_version: 7,
      former_household_scope: 'requester_own_invitation_actions_outside_current_household_v1',
      table_counts: { ...counts, [CATEGORY]: history.rows },
    } };
    if (bytes(result) > 25 * 1024 * 1024) fail();
    return result;
  } catch { throw new DataExportError(); }
  finally {
    signal?.removeEventListener('abort', cancel);
    try { unsubscribe?.(); } catch { /* Never return provider diagnostics. */ }
  }
}
