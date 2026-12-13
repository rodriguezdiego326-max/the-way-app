import { supabase } from '@/lib/supabase';
import { DataExportError } from '@/lib/dataExport';
import { exportAccountDataWithBilling } from '@/lib/dataExportBilling';

// Opt-in v6 candidate. Build 308 and production entry points remain unchanged.
export const COMMUNITY_EXPORT_FIELDS = {
  community_app_roles: { role: 'app_role', active: 'boolean', created_at: 'timestamp', updated_at: 'timestamp' },
  community_church_profiles: { name: 'text', city: 'nullable_text', website: 'nullable_text', created_at: 'nullable_timestamp', source: 'text' },
  community_circles: { name: 'text', circle_type: 'text', description: 'nullable_text', privacy: 'text', created_at: 'nullable_timestamp', updated_at: 'nullable_timestamp' },
  community_family_memberships: { family_reference: 'uuid', role: 'family_role', joined_at: 'timestamp' },
  community_family_invitations: { participant_role: 'invitation_role', expires_at: 'nullable_timestamp', accepted_at: 'nullable_timestamp', revoked_at: 'nullable_timestamp', created_at: 'timestamp' },
  community_sermons: { date: 'timestamp', speaker: 'nullable_text', title: 'nullable_text', passage: 'text', series: 'nullable_text', created_at: 'nullable_timestamp' },
} as const;
type Row = Record<string, unknown>;
type Records = Record<keyof typeof COMMUNITY_EXPORT_FIELDS, Row[]>;
type Scope = { id: string; family_profile_id: string; role: 'OWNER' | 'ADULT' }[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const keys = (v: Row, names: string[]) => Object.keys(v).sort().join(',') === [...names].sort().join(',');
const fail = (): never => { throw new DataExportError(); };
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
const check = (signal: AbortSignal) => { if (signal.aborted) fail(); };
function timestamp(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.exec(v);
  if (!m || !Number.isFinite(Date.parse(v))) return false;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y > 0 && mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] && h < 24 && mi < 60 && s < 60;
}
function valid(v: unknown, type: string): boolean {
  switch (type) {
    case 'text': return typeof v === 'string';
    case 'nullable_text': return v === null || typeof v === 'string';
    case 'boolean': return typeof v === 'boolean';
    case 'timestamp': return timestamp(v);
    case 'nullable_timestamp': return v === null || timestamp(v);
    case 'uuid': return typeof v === 'string' && UUID.test(v);
    case 'app_role': return v === 'APP_OWNER' || v === 'APP_ADMIN';
    case 'family_role': return v === 'OWNER' || v === 'ADULT';
    case 'invitation_role': return v === 'issuer' || v === 'acceptor' || v === 'both';
    default: return false;
  }
}
function scope(value: unknown): Scope {
  if (!Array.isArray(value) || value.length > 1) return fail();
  return value.map(row => {
    if (!object(row) || !keys(row, ['id', 'family_profile_id', 'role']) || !valid(row.id, 'uuid') ||
      !valid(row.family_profile_id, 'uuid') || !valid(row.role, 'family_role')) return fail();
    return { id: row.id, family_profile_id: row.family_profile_id, role: row.role } as Scope[number];
  });
}
async function readScope(profileId: string, signal: AbortSignal): Promise<Scope> {
  check(signal);
  const { data, error, count } = await supabase.from('family_account_memberships')
    .select('id,profile_id,family_profile_id,role', { count: 'exact' }).eq('profile_id', profileId)
    .order('id', { ascending: true }).range(0, 249).abortSignal(signal);
  check(signal);
  if (error || !Array.isArray(data) || count !== data.length || data.length > 1 || data.some(row => row.profile_id !== profileId)) return fail();
  return scope(data.map(({ id, family_profile_id, role }) => ({ id, family_profile_id, role })));
}
export async function collectCommunityExport(profileId: string, signal: AbortSignal, maxRows = 50000, maxBytes = 25 * 1024 * 1024) {
  try {
    check(signal);
    if (!UUID.test(profileId) || !Number.isSafeInteger(maxRows) || maxRows < 0 || maxRows > 50000 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > 25 * 1024 * 1024) fail();
    const { data, error } = await supabase.rpc('export_my_community_records_v1', {}).abortSignal(signal);
    check(signal);
    const categories = Object.keys(COMMUNITY_EXPORT_FIELDS) as (keyof Records)[];
    if (error || !object(data) || !keys(data, ['schema_version', 'profile_id', 'scope_memberships', 'table_counts', ...categories]) ||
      data.schema_version !== 1 || data.profile_id !== profileId || !object(data.table_counts) || !keys(data.table_counts, categories)) fail();
    const payload = data as Row, counts = payload.table_counts as Row;
    if (bytes(payload) > maxBytes) fail();
    const membershipScope = scope(payload.scope_memberships);
    const records = Object.fromEntries<Row[]>(categories.map(k => [k, []])) as Records;
    let rows = 0;
    for (const category of categories) {
      const list = payload[category], fields = COMMUNITY_EXPORT_FIELDS[category];
      if (!Array.isArray(list) || !Number.isSafeInteger(counts[category]) || counts[category] !== list.length) fail();
      rows += (list as unknown[]).length;
      if (rows > maxRows) fail();
      for (const row of list as unknown[]) {
        if (!object(row) || !keys(row, Object.keys(fields)) || !Object.entries(fields).every(([k, t]) => valid(row[k], t))) fail();
        records[category].push(Object.fromEntries(Object.keys(fields).map(k => [k, (row as Row)[k]])));
      }
    }
    if (records.community_app_roles.length > 1 || records.community_family_memberships.length !== membershipScope.length ||
      records.community_family_memberships.some((r, i) => r.family_reference !== membershipScope[i].family_profile_id || r.role !== membershipScope[i].role) ||
      (!membershipScope.length && records.community_family_invitations.length)) fail();
    return { records, rows, membershipScope };
  } catch { throw new DataExportError(); }
}
export async function exportAccountDataWithCommunity(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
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
    const community = await collectCommunityExport(profileId, controller.signal);
    if (JSON.stringify(before) !== JSON.stringify(community.membershipScope)) fail();
    const base = await exportAccountDataWithBilling(profileId, controller.signal);
    check(controller.signal);
    if (!object(base.export_manifest) || base.export_manifest.schema_version !== 5 || !object(base.export_manifest.table_counts) || !Array.isArray(base.family_profiles)) fail();
    const manifest = base.export_manifest as Row, counts = manifest.table_counts as Row;
    if (Object.keys(counts).length !== 62 || Object.values(counts).some(n => !Number.isSafeInteger(n) || (n as number) < 0)) fail();
    const families = base.family_profiles as Row[];
    // v5 verifies owner/role consistency before sanitization; its file omits
    // the household owner's account ID. Bind only the safe household ID here.
    if (families.length !== before.length || families.some((f, i) => f.id !== before[i].family_profile_id)) fail();
    const after = await readScope(profileId, controller.signal);
    if (JSON.stringify(before) !== JSON.stringify(after)) fail();
    const lastUser = await supabase.auth.getUser();
    check(controller.signal);
    if (lastUser.error || lastUser.data?.user?.id !== profileId) fail();
    // Existing v5 reads memberships twice; this wrapper reads them twice more.
    const total = Object.values(counts).reduce<number>((n, v) => n + (v as number), community.rows) + 4 * before.length;
    if (total > 50000) fail();
    const result = { ...base, ...community.records, export_manifest: { ...manifest, schema_version: 6,
      community_scope: 'requester_and_current_household_history_v1',
      table_counts: { ...counts, ...Object.fromEntries(Object.entries(community.records).map(([key, rows]) => [key, rows.length])) },
    } };
    if (bytes(result) > 25 * 1024 * 1024) fail();
    return result;
  } catch { throw new DataExportError(); }
  finally {
    signal?.removeEventListener('abort', cancel);
    try { unsubscribe?.(); } catch { /* Keep provider diagnostics out of errors. */ }
  }
}
