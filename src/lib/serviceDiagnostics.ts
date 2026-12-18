import { supabase } from './supabase';

export type UsageSample = {
  totalRequests: number;
  failureRate: number | null;
  avgLatency: number | null;
  latencySamples: number;
};

const columnMissing = (error: { code?: string } | null) =>
  error?.code === '42703' || error?.code === 'PGRST204';

const finite = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0;

// This is a sample of visible provider attempts. A successful empty read may
// reflect row visibility. It never establishes service availability or spend.
export async function getAiUsageStats(signal?: AbortSignal): Promise<UsageSample | null> {
  try {
    const sample = async (column: 'request_latency_ms' | 'latency_ms') => {
      const request = supabase.from('ai_usage_log').select('success,' + column)
        .eq('provider', 'openai').order('created_at', { ascending: false }).limit(500);
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      return { data: data as unknown as Record<string, unknown>[] | null, error, column };
    };
    let result = await sample('request_latency_ms');
    if (columnMissing(result.error) && !signal?.aborted) result = await sample('latency_ms');
    const { data, error, column } = result;
    if (error || !Array.isArray(data) || data.some(row => typeof row?.success !== 'boolean')) return null;
    const latencies = data.map(row => row[column]).filter(finite);
    return {
      totalRequests: data.length,
      failureRate: data.length ? data.filter(row => !row.success).length / data.length : null,
      avgLatency: latencies.length ? latencies.reduce((sum, n) => sum + n, 0) / latencies.length : null,
      latencySamples: latencies.length,
    };
  } catch { return null; }
}

export type Reachability = 'responded' | 'unavailable' | 'not_checked';

export async function checkAskStatus(token: string, signal: AbortSignal): Promise<Reachability> {
  if (!token || signal.aborted) return 'not_checked';
  try {
    // Earlier releases billed a generation on /health. Never fall back to it.
    const url = new URL('/functions/v1/the-way-intelligence/status', import.meta.env.VITE_SUPABASE_URL);
    if (url.protocol !== 'https:') return 'not_checked';
    const response = await fetch(url, {
      method: 'GET', signal, redirect: 'error', cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY },
    });
    if (response.status === 404 || response.status === 405) return 'not_checked';
    if (response.status !== 200 || response.redirected) return 'unavailable';
    const body = await response.json();
    return body?.status === 'ok' && body.provider_check === 'not_run' ? 'responded' : 'unavailable';
  } catch { return 'unavailable'; }
}

async function versions(signal: AbortSignal) {
  const read = async (name: 'component' | 'id') => {
    const { data, error } = await supabase.from('system_versions').select(name + ',version')
      .order(name).limit(50).abortSignal(signal);
    return { data: data as unknown as Record<string, unknown>[] | null, error, name };
  };
  let result = await read('component');
  if (columnMissing(result.error) && !signal.aborted) result = await read('id');
  if (result.error || !Array.isArray(result.data)) return null;
  return result.data.flatMap(row => {
    const name = row?.[result.name];
    return typeof name === 'string' && typeof row?.version === 'string'
      ? [{ name: name.slice(0, 80), version: row.version.slice(0, 60) }] : [];
  });
}

async function audit(signal: AbortSignal) {
  const { data, error } = await supabase.from('audit_trail').select('action,created_at')
    .order('created_at', { ascending: false }).limit(20).abortSignal(signal);
  if (error || !Array.isArray(data)) return null;
  return data.filter(row => typeof row?.action === 'string' && /^[a-z0-9_ -]{1,80}$/i.test(row.action)
    && typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at)));
}

async function visibleSources(signal: AbortSignal) {
  const { count, error } = await supabase.from('library_sources').select('id', { count: 'exact', head: true })
    .eq('content_status', 'verified').eq('verified', true).abortSignal(signal);
  return !error && finite(count) && Number.isInteger(count) ? count : null;
}

async function database(signal: AbortSignal): Promise<Reachability> {
  const { error } = await supabase.from('app_settings').select('id').limit(1).abortSignal(signal);
  return error ? 'unavailable' : 'responded';
}

export async function readDiagnostics(token: string, signal: AbortSignal, includeAudit: boolean) {
  const [service, db, usage, sources, builds, events] = await Promise.all([
    checkAskStatus(token, signal), database(signal).catch(() => 'unavailable' as const),
    getAiUsageStats(signal), visibleSources(signal).catch(() => null),
    versions(signal).catch(() => null), includeAudit ? audit(signal).catch(() => null) : null,
  ]);
  return { service, db, usage, sources, builds, events };
}

export type Diagnostics = Awaited<ReturnType<typeof readDiagnostics>>;
