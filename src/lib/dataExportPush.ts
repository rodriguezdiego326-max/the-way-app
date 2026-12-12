import { supabase } from '@/lib/supabase';

// Versioned, opt-in projection. Routing keys and database/device identifiers
// never leave the database through this RPC, including in ordering metadata.
export const PUSH_EXPORT_FIELDS = {
  push_devices: {
    platform: 'platform', environment: 'environment', enabled: 'boolean', app_build: 'build',
    created_at: 'timestamp', updated_at: 'timestamp', last_registered_at: 'timestamp', invalidated_at: 'nullable_timestamp',
  },
  push_deliveries: {
    status: 'status', attempt_count: 'count', last_attempt_at: 'nullable_timestamp', created_at: 'timestamp', updated_at: 'timestamp',
  },
} as const;

type Row = Record<string, unknown>;
type PushRecords = Record<keyof typeof PUSH_EXPORT_FIELDS, Row[]>;
const object = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (v: Row, keys: string[]) => Object.keys(v).sort().join(',') === [...keys].sort().join(',');
const fail = (): never => { throw new Error('data_export_unavailable'); };
const timestamp = (v: unknown) => typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v) && Number.isFinite(Date.parse(v));
function valid(value: unknown, type: string): boolean {
  switch (type) {
    case 'platform': return value === 'ios';
    case 'environment': return value === 'sandbox' || value === 'production';
    case 'boolean': return typeof value === 'boolean';
    case 'build': return value === null || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 100000);
    case 'timestamp': return timestamp(value);
    case 'nullable_timestamp': return value === null || timestamp(value);
    case 'status': return ['pending', 'sent', 'suppressed', 'failed', 'invalid_token'].includes(value as string);
    case 'count': return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 2147483647;
    default: return false;
  }
}

export async function collectPushExport(profileId: string, signal: AbortSignal, maxRows: number, maxBytes: number): Promise<{ records: PushRecords; rows: number; bytes: number }> {
  if (signal.aborted) fail();
  // No target account, cursor, device ID or credentials are accepted as arguments.
  const { data: response, error } = await supabase.rpc('export_my_push_records_v1', {}).abortSignal(signal);
  const data: unknown = response;
  if (signal.aborted || error || !object(data) ||
      !exactKeys(data, ['schema_version', 'profile_id', 'table_counts', ...Object.keys(PUSH_EXPORT_FIELDS)]) ||
      data.schema_version !== 1 || data.profile_id !== profileId || !object(data.table_counts) ||
      !exactKeys(data.table_counts, Object.keys(PUSH_EXPORT_FIELDS))) fail();
  const payload = data as Row, counts = payload.table_counts as Row;
  const bytes = new TextEncoder().encode(JSON.stringify(payload)).length;
  if (bytes > maxBytes) fail();
  const result: PushRecords = { push_devices: [], push_deliveries: [] };
  let total = 0;
  for (const table of Object.keys(PUSH_EXPORT_FIELDS) as (keyof PushRecords)[]) {
    const rows = payload[table], fields = PUSH_EXPORT_FIELDS[table];
    if (!Array.isArray(rows) || !Number.isSafeInteger(counts[table]) || counts[table] !== rows.length) fail();
    total += (rows as unknown[]).length;
    if (total > maxRows) fail();
    for (const row of rows as unknown[]) {
      if (!object(row) || !exactKeys(row, Object.keys(fields)) ||
          !Object.entries(fields).every(([key, type]) => valid(row[key], type))) fail();
      // Copy the independently allowed fields; transport/account metadata stays out.
      result[table].push(Object.fromEntries(Object.keys(fields).map(key => [key, (row as Row)[key]])));
    }
  }
  return { records: result, rows: total, bytes };
}
