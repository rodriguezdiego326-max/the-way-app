import { supabase } from '@/lib/supabase';
import { DataExportError, exportAccountDataWithPush } from '@/lib/dataExport';

// Opt-in candidate. Existing installed export entry points are unchanged.
// Apple transaction references identify only the requester's own purchases;
// signed payloads, reviewer identities and queue credentials are never exported.
export const BILLING_EXPORT_FIELDS = {
  billing_adult_review_requests: { requested_at: 'timestamp', state: 'review_state', reviewed_at: 'nullable_timestamp' },
  billing_adult_review_audit: { action: 'review_action', recorded_at: 'timestamp' },
  billing_adult_eligibility: { verified_at: 'timestamp', expires_at: 'timestamp' },
  billing_daily_usage: { day_utc: 'date', feature: 'feature', used: 'positive_count' },
  billing_family_seats: { participant_role: 'participant_role', state: 'seat_state', created_at: 'timestamp', expires_at: 'timestamp', accepted_at: 'nullable_timestamp', revoked_at: 'nullable_timestamp' },
  billing_purchase_lineages: { original_transaction_id: 'transaction_id' },
  billing_transaction_ownership: { original_transaction_id: 'transaction_id', transaction_id: 'transaction_id' },
  billing_observations: { original_transaction_id: 'transaction_id', transaction_id: 'transaction_id', observed_at: 'timestamp', signed_at: 'timestamp', product_id: 'product', apple_status: 'apple_status', expires_at: 'timestamp', eligible: 'boolean', environment: 'environment' },
  billing_grace_evidence: { original_transaction_id: 'transaction_id', observed_at: 'timestamp', renewal_signed_at: 'timestamp', grace_expires_at: 'timestamp', paid_renewal: 'boolean' },
  billing_notifications: { original_transaction_id: 'transaction_id', transaction_id: 'transaction_id', environment: 'environment', notification_type: 'notification_type', signed_at: 'timestamp', received_at: 'timestamp', state: 'notification_state' },
  billing_notification_reviews: { original_transaction_id: 'transaction_id', transaction_id: 'transaction_id', reason: 'review_reason', recorded_at: 'timestamp' },
  billing_refresh_jobs: { original_transaction_id: 'transaction_id', state: 'job_state' },
} as const;

type Row = Record<string, unknown>;
type Records = Record<keyof typeof BILLING_EXPORT_FIELDS, Row[]>;
const object = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v: Row, keys: string[]) => Object.keys(v).sort().join(',') === [...keys].sort().join(',');
const fail = (): never => { throw new DataExportError(); };
const timestamp = (v: unknown) => typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
const enums: Record<string, readonly string[]> = {
  review_state: ['pending', 'approved', 'declined', 'withdrawn'], review_action: ['approved', 'declined', 'revoked'],
  feature: ['ask'], participant_role: ['purchaser', 'recipient'], seat_state: ['pending', 'accepted', 'revoked'],
  environment: ['Production'], notification_state: ['queued', 'leased', 'completed'],
  review_reason: ['unbound', 'review', 'exhausted'], job_state: ['queued', 'leased', 'review'],
  product: ['com.rfgforge.solapath.plus.monthly', 'com.rfgforge.solapath.plus.annual', 'com.rfgforge.solapath.family.monthly', 'com.rfgforge.solapath.family.annual'],
};
function valid(v: unknown, type: string): boolean {
  if (enums[type]) return typeof v === 'string' && enums[type].includes(v);
  switch (type) {
    case 'timestamp': return timestamp(v);
    case 'nullable_timestamp': return v === null || timestamp(v);
    case 'date': return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
    case 'boolean': return typeof v === 'boolean';
    case 'transaction_id': return typeof v === 'string' && /^[0-9]{1,30}$/.test(v);
    case 'notification_type': return typeof v === 'string' && /^[A-Z_]{1,64}$/.test(v);
    case 'positive_count': return Number.isInteger(v) && (v as number) > 0 && (v as number) <= 2147483647;
    case 'apple_status': return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;
    default: return false;
  }
}

export async function collectBillingExport(profileId: string, signal: AbortSignal, maxRows = 50000, maxBytes = 25 * 1024 * 1024): Promise<{ records: Records; rows: number; bytes: number }> {
  try {
    if (signal.aborted || !Number.isSafeInteger(maxRows) || maxRows < 0 || maxRows > 50000 || !Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > 25 * 1024 * 1024) fail();
    const { data, error } = await supabase.rpc('export_my_billing_records_v1', {}).abortSignal(signal);
    const categories = Object.keys(BILLING_EXPORT_FIELDS) as (keyof Records)[];
    if (signal.aborted || error || !object(data) || !exactKeys(data, ['schema_version', 'profile_id', 'table_counts', ...categories]) ||
        data.schema_version !== 1 || data.profile_id !== profileId || !object(data.table_counts) || !exactKeys(data.table_counts, categories)) fail();
    const payload = data as Row, counts = payload.table_counts as Row;
    const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
    if (bytes > maxBytes) fail();
    const result = Object.fromEntries<Row[]>(categories.map(k => [k, []])) as Records;
    let total = 0;
    for (const category of categories) {
      const rows = payload[category], fields = BILLING_EXPORT_FIELDS[category];
      if (!Array.isArray(rows) || !Number.isSafeInteger(counts[category]) || counts[category] !== rows.length) fail();
      total += (rows as unknown[]).length;
      if (total > maxRows) fail();
      for (const row of rows as unknown[]) {
        if (!object(row) || !exactKeys(row, Object.keys(fields)) || !Object.entries(fields).every(([key, type]) => valid(row[key], type))) fail();
        result[category].push(Object.fromEntries(Object.keys(fields).map(key => [key, (row as Row)[key]])));
      }
    }
    return { records: result, rows: total, bytes };
  } catch { throw new DataExportError(); }
}

export async function exportAccountDataWithBilling(profileId: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  let unsubscribe: (() => void) | undefined;
  const cancel = () => controller.abort();
  const check = () => { if (controller.signal.aborted) fail(); };
  try {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(profileId) || signal?.aborted) fail();
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== profileId) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    check();
    const { data, error } = await supabase.auth.getUser();
    check();
    if (error || data?.user?.id !== profileId) fail();
    // Billing contains only direct subject history, no shared content. Read it
    // before v4, whose unchanged final Auth and household checks protect the
    // subsequent personal/shared records. The outer listener spans both reads.
    const billing = await collectBillingExport(profileId, controller.signal);
    check();
    const base = await exportAccountDataWithPush(profileId, controller.signal);
    check();
    if (!object(base.export_manifest) || base.export_manifest.schema_version !== 4 || !object(base.export_manifest.table_counts) || !Array.isArray(base.family_profiles)) fail();
    const manifest = base.export_manifest as Row, counts = manifest.table_counts as Row;
    if (Object.values(counts).some(n => !Number.isSafeInteger(n) || (n as number) < 0)) fail();
    // v4 also reads the requester's membership twice without exporting it.
    const total = Object.values(counts).reduce<number>((n, v) => n + (v as number), billing.rows) + 2 * (base.family_profiles as unknown[]).length;
    if (total > 50000) fail();
    const result = { ...base, ...billing.records, export_manifest: { ...manifest, schema_version: 5,
      billing_scope: 'requester_billing_history_v1',
      table_counts: { ...counts, ...Object.fromEntries(Object.entries(billing.records).map(([key, rows]) => [key, rows.length])) },
    } };
    if (new TextEncoder().encode(JSON.stringify(result)).length > 25 * 1024 * 1024) fail();
    return result;
  } catch { throw new DataExportError(); }
  finally {
    signal?.removeEventListener('abort', cancel);
    try { unsubscribe?.(); } catch { /* No provider diagnostics in an export failure. */ }
  }
}
