import { supabase } from '@/lib/supabase';
import { DataExportError } from '@/lib/dataExport';
import { exportAccountDataWithPreferences } from '@/lib/dataExportPreferences';

export const EMAIL_HISTORY_EXPORT_FIELDS = {
  communication_email_enrollments: ['enrolled_at', 'revoked_at'],
  communication_email_unsubscribe_tests: ['issued_at', 'expires_at', 'used_at'],
} as const;
const CATEGORIES = Object.keys(EMAIL_HISTORY_EXPORT_FIELDS) as (keyof typeof EMAIL_HISTORY_EXPORT_FIELDS)[];
type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const exact = (v: Row, keys: readonly string[]) => Object.keys(v).sort().join() === [...keys].sort().join();
const fail = (): never => { throw new DataExportError(); };
const check = (s: AbortSignal) => { if (s.aborted) fail(); };
function timestamp(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,6})?(Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)$/.exec(v);
  if (!m || !Number.isFinite(Date.parse(v))) return false;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return y > 0 && mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1] && h < 24 && mi < 60 && s < 60;
}
export function validateEmailHistory(data: unknown): Record<string, Row[]> {
  if (!object(data) || !exact(data, ['schema_version', ...CATEGORIES]) || data.schema_version !== 1) return fail();
  const result: Record<string, Row[]> = {};
  for (const name of CATEGORIES) {
    const rows = data[name];
    if (!Array.isArray(rows) || rows.length > 1) return fail();
    result[name] = rows.map((row: unknown) => {
      if (!object(row) || !exact(row, EMAIL_HISTORY_EXPORT_FIELDS[name])) return fail();
      const nullable = name === 'communication_email_enrollments' ? 'revoked_at' : 'used_at';
      for (const field of EMAIL_HISTORY_EXPORT_FIELDS[name]) {
        if (!(field === nullable && row[field] === null) && !timestamp(row[field])) return fail();
      }
      const start = name === 'communication_email_enrollments' ? row.enrolled_at : row.issued_at;
      if (row[nullable] !== null && Date.parse(row[nullable] as string) < Date.parse(start as string)) return fail();
      if (name === 'communication_email_unsubscribe_tests' &&
          (Date.parse(row.expires_at as string) <= Date.parse(start as string) ||
           (row.used_at !== null && Date.parse(row.used_at as string) > Date.parse(row.expires_at as string)))) return fail();
      return Object.fromEntries(EMAIL_HISTORY_EXPORT_FIELDS[name].map(field => [field, row[field]]));
    });
  }
  return result;
}
// v9 remains isolated staging source until complete hosted/native/device qualification.
export async function exportAccountDataWithEmailHistory(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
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
    const { data, error } = await supabase.rpc('export_my_communication_email_history_v1', {}).abortSignal(controller.signal);
    check(controller.signal);
    if (error) fail();
    const records = validateEmailHistory(data);
    const base = await exportAccountDataWithPreferences(profileId, controller.signal);
    check(controller.signal);
    const manifest = base.export_manifest;
    if (!object(manifest) || manifest.schema_version !== 8 ||
        manifest.preference_scope !== 'requester_existing_communication_preferences_v1' ||
        !object(manifest.table_counts) || Object.keys(manifest.table_counts).length !== 70 ||
        CATEGORIES.some(name => Object.prototype.hasOwnProperty.call(base, name) || Object.prototype.hasOwnProperty.call(manifest.table_counts, name)) ||
        !Array.isArray(base.community_family_memberships)) fail();
    const counts = (manifest as Row).table_counts as Row;
    if (Object.entries(counts).some(([name, count]) => !Number.isSafeInteger(count) || (count as number) < 0 ||
        !Array.isArray(base[name]) || base[name].length !== count)) fail();
    const total = Object.values(counts).reduce<number>((n, v) => n + (v as number), Object.values(records).reduce((n, rows) => n + rows.length, 0)) +
      6 * (base.community_family_memberships as unknown[]).length;
    if (total > 50000) fail();
    await identity();
    const result = { ...base, ...records, export_manifest: { ...(manifest as Row), schema_version: 9,
      email_history_scope: 'requester_retained_email_enrollment_and_unsubscribe_test_v1',
      table_counts: { ...counts, ...Object.fromEntries(CATEGORIES.map(name => [name, records[name].length])) } } };
    if (new TextEncoder().encode(JSON.stringify(result)).length > 25 * 1024 * 1024) fail();
    return result;
  } catch { throw new DataExportError(); }
  finally { signal?.removeEventListener('abort', cancel); try { unsubscribe?.(); } catch { /* sanitized */ } }
}
