import { supabase } from '@/lib/supabase';
import { DataExportError } from '@/lib/dataExport';
import { exportAccountDataWithFormerHousehold } from '@/lib/dataExportFormerHousehold';

export const COMMUNICATION_PREFERENCE_EXPORT_FIELDS = ['channel', 'opted_in', 'updated_at'] as const;
type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const exact = (v: Row, keys: readonly string[]) => Object.keys(v).sort().join() === [...keys].sort().join();
const fail = (): never => { throw new DataExportError(); };
const check = (s: AbortSignal) => { if (s.aborted) fail(); };
const CATEGORY = 'communication_preferences';
function timestamp(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)$/.exec(v);
  if (!m || !Number.isFinite(Date.parse(v))) return false;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y > 0 && mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] && h < 24 && mi < 60 && s < 60;
}
export function validateCommunicationPreferences(data: unknown): Row[] {
  if (!object(data) || !exact(data, ['schema_version', CATEGORY]) || data.schema_version !== 1 ||
      !Array.isArray(data[CATEGORY]) || data[CATEGORY].length > 3) return fail();
  let previous = '';
  return data[CATEGORY].map((row: unknown) => {
    if (!object(row) || !exact(row, COMMUNICATION_PREFERENCE_EXPORT_FIELDS) ||
        typeof row.channel !== 'string' || !['email', 'in_app', 'push'].includes(row.channel) ||
        row.channel <= previous || typeof row.opted_in !== 'boolean' || !timestamp(row.updated_at)) return fail();
    previous = row.channel;
    return { channel: row.channel, opted_in: row.opted_in, updated_at: row.updated_at };
  });
}
// v8 is opt-in for the isolated staging app until combined hosted/device qualification.
export async function exportAccountDataWithPreferences(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const controller = new AbortController(), cancel = () => controller.abort();
  let unsubscribe: (() => void) | undefined;
  const identity = async () => {
    check(controller.signal);
    const user = await supabase.auth.getUser();
    check(controller.signal);
    if (user.error || user.data?.user?.id !== profileId) fail();
  };
  try {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(profileId) || signal?.aborted) fail();
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== profileId) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    await identity();
    const { data, error } = await supabase.rpc('export_my_communication_preferences_v1', {}).abortSignal(controller.signal);
    check(controller.signal);
    if (error) fail();
    const preferences = validateCommunicationPreferences(data);
    const base = await exportAccountDataWithFormerHousehold(profileId, controller.signal);
    check(controller.signal);
    const manifest = base.export_manifest;
    if (!object(manifest) || manifest.schema_version !== 7 ||
        manifest.former_household_scope !== 'requester_own_invitation_actions_outside_current_household_v1' ||
        !object(manifest.table_counts) || Object.keys(manifest.table_counts).length !== 69 ||
        Object.prototype.hasOwnProperty.call(base, CATEGORY) || Object.prototype.hasOwnProperty.call(manifest.table_counts, CATEGORY) ||
        !Array.isArray(base.community_family_memberships)) fail();
    const counts = (manifest as Row).table_counts as Row;
    if (Object.entries(counts).some(([name, count]) => !Number.isSafeInteger(count) || (count as number) < 0 ||
        !Array.isArray(base[name]) || base[name].length !== count)) fail();
    const total = Object.values(counts).reduce<number>((n, v) => n + (v as number), preferences.length) +
      6 * (base.community_family_memberships as unknown[]).length;
    if (total > 50000) fail();
    await identity();
    const result = { ...base, [CATEGORY]: preferences, export_manifest: { ...(manifest as Row), schema_version: 8,
      preference_scope: 'requester_existing_communication_preferences_v1', table_counts: { ...counts, [CATEGORY]: preferences.length } } };
    if (new TextEncoder().encode(JSON.stringify(result)).length > 25 * 1024 * 1024) fail();
    return result;
  } catch { throw new DataExportError(); }
  finally { signal?.removeEventListener('abort', cancel); try { unsubscribe?.(); } catch { /* sanitized */ } }
}
