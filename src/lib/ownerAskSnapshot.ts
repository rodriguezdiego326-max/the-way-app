import { supabase } from '@/lib/supabase';

// Enable only with the matching server functions. A failed read must never
// silently retry using the older direct table permissions.
export const ownerSnapshotsEnabled = import.meta.env?.VITE_SOLAPATH_OWNER_READS === 'metadata-v1';
type View = 'catalog' | 'usage' | 'openai' | 'sources';
async function read(view: View, signal?: AbortSignal): Promise<unknown> {
  if (!ownerSnapshotsEnabled || signal?.aborted) throw Error('owner_unavailable');
  const before = await supabase.auth.getSession();
  const session = before.data.session;
  if (before.error || !session?.user.id || !session.access_token) throw Error('owner_unavailable');
  const req = supabase.rpc('solapath_owner_snapshot', { p_view: view });
  const { data, error } = await req.abortSignal(signal
    ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000));
  const after = await supabase.auth.getSession();
  if (error || after.error || signal?.aborted || after.data.session?.user.id !== session.user.id ||
      after.data.session?.access_token !== session.access_token) throw Error('owner_unavailable');
  return data;
}
function count(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}
function shape(x: unknown, keys: string): x is Record<string, unknown> {
  return !!x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).sort().join(' ') === keys;
}
const label = (x: unknown): x is string => typeof x === 'string' && !!x.trim() && x.length <= 512 && !/\p{Cc}/u.test(x);

export async function ownerCatalog() {
  const data = await read('catalog');
  if (!Array.isArray(data) || data.length > 100) throw Error('library_unavailable');
  const seen = new Set<string>();
  return data.map(x => {
    if (!shape(x, 'author id kind level section tags title') || !label(x.id) || seen.has(x.id) ||
      !label(x.kind) || !label(x.title) || !count(x.level) || x.level < 1 || x.level > 6 ||
      !(x.author === null || label(x.author)) || !(x.section === null || label(x.section)) ||
      !Array.isArray(x.tags) || x.tags.length > 50 ||
      !x.tags.every(tag => typeof tag === 'string' && /^[a-z0-9_]{1,80}$/.test(tag))) {
      throw Error('library_unavailable');
    }
    seen.add(x.id);
    return { id:x.id, title:x.title, author:x.author, section:x.section, kind:x.kind, level:x.level, tags:x.tags as string[] };
  });
}

export async function ownerSourceCount(signal: AbortSignal) {
  const n = await read('sources', signal);
  return count(n) ? n : null;
}

export async function ownerUsage(view: 'openai' | 'usage', signal?: AbortSignal) {
  try {
    const x = await read(view, signal);
    if (!shape(x,'failed input known latency models n output samples') ||
        !count(x.n) || x.n > 500 || x.known !== x.n || !count(x.failed) || x.failed > x.n ||
        !count(x.samples) || x.samples > x.n ||
        !(x.input === null || count(x.input)) || !(x.output === null || count(x.output)) ||
        !Array.isArray(x.models) || x.models.length > x.n) return null;
    const avgLatency = x.latency;
    if (!(avgLatency === null || (typeof avgLatency === 'number' && Number.isFinite(avgLatency) && avgLatency >= 0)) ||
        (x.samples === 0) !== (avgLatency === null)) return null;
    const seen = new Set<string>();
    const byModel = x.models.map(row => {
      if (!shape(row,'model n') || !label(row.model) || !/^[a-zA-Z0-9_.:-]{1,96}$/.test(row.model) ||
          seen.has(row.model) || !count(row.n) || row.n < 1) throw Error('usage_unavailable');
      seen.add(row.model);
      return { model: row.model, count: row.n, cost: null };
    });
    if (byModel.reduce((sum,m) => sum + m.count, 0) !== x.n) return null;
    return {
      totalRequests: x.n, failureRate: x.n ? x.failed / x.n : null, avgLatency, latencySamples: x.samples,
      totalInputTokens: x.input, totalOutputTokens: x.output, totalCost: null, byModel,
      recent: [] as {model:string;success:boolean;time:string|null}[],
    };
  } catch { return null; }
}
