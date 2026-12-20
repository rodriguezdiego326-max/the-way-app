import { trackLogin } from './sameLogin';
import { supabase } from '@/lib/supabase';
import { readOwnedSermonSnapshot } from '@/lib/sermonRecordingStore';
import { deliverDataExport, type ExportDeliveryPhase } from '@/lib/dataExportFile';

const maxBytes = 25 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = () => { throw new Error('device_recording_export_unavailable'); };
function str(value: unknown): string {
  if (typeof value !== 'string') return fail();
  return value;
}
function nullable(value: unknown): string | null {
  return value === null ? null : str(value);
}
function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return fail();
  return value.map(str);
}
function date(value: unknown): string {
  const text = str(value);
  if (!Number.isFinite(Date.parse(text))) return fail();
  return text;
}

// The collector returns only an allowlisted JSON projection. No native paths,
// source filenames, transcript fingerprints, tokens, or other users' records.
async function collectDeviceSermonExport(owner: string) {
  if (!UUID.test(owner)) return fail();
  const { recordings, captures } = await readOwnedSermonSnapshot(owner);
  let bytes = 0;
  const ids = new Set<string>();
  const accountRecord = (id: string, profileId: string) => {
    if (profileId !== owner || !UUID.test(id) || ids.has(id)) fail();
    ids.add(id);
  };
  const bounded = <T>(record: T): T => {
    bytes += new TextEncoder().encode(JSON.stringify(record, null, 2)).length;
    if (bytes > maxBytes) fail();
    return record;
  };
  if (recordings.length + captures.length > 1000) return fail();
  const recordingRows = recordings.map(({ meta, transcript, insights }) => {
    accountRecord(meta.id, meta.profileId);
    if (!Number.isSafeInteger(meta.durationMs) || meta.durationMs < 0) return fail();
    if (transcript && transcript.recordingId !== meta.id) return fail();
    if (insights && insights.recordingId !== meta.id) return fail();
    const result = insights?.insights;
    if (insights && !result) return fail();
    if (result && (!Array.isArray(result.mainPoints) || !Array.isArray(result.scriptureReferences))) return fail();
    return bounded({
      recording_id: meta.id, title: nullable(meta.title), preacher: nullable(meta.preacher),
      service_name: nullable(meta.serviceName), started_at: date(meta.startedAt), created_at: date(meta.createdAt),
      duration_ms: meta.durationMs,
      transcript: transcript ? { text: str(transcript.text), created_at: date(transcript.createdAt) } : null,
      insights: result && insights ? {
        created_at: date(insights.createdAt),
        language: insights.language === undefined ? null : (insights.language === 'en' || insights.language === 'es' ? insights.language : fail()),
        summary: str(result.summary),
        main_points: result.mainPoints.map(p => ({ title: str(p.title), summary: str(p.summary) })),
        scripture_references: result.scriptureReferences.map(r => ({ reference: str(r.reference), context: str(r.context),
          confidence: r.confidence === 'explicit' || r.confidence === 'likely' ? r.confidence : fail() })),
        application_takeaways: strings(result.applicationTakeaways), reflection_questions: strings(result.reflectionQuestions),
        limitations: strings(result.limitations), generated_at: date(result.generatedAt), model_version: str(result.modelVersion),
      } : null,
    });
  });
  const captureRows = captures.map(c => {
    accountRecord(c.id, c.profileId);
    if (c.fileName !== c.id + '.m4a') return fail();
    return bounded({ recording_id: c.id, started_at: date(c.startedAt), status: 'unresolved_capture_intent' });
  });
  const payload = {
    export_manifest: { schema_version: 1, scope: 'owner_recording_text_this_device_only',
      original_audio_included: false, other_devices_included: false, snapshot: 'single_indexeddb_transaction',
      recording_count: recordingRows.length, pending_capture_count: captureRows.length },
    exported_at: new Date().toISOString(),
    recordings: recordingRows, pending_captures: captureRows,
  };
  if (new TextEncoder().encode(JSON.stringify(payload, null, 2)).length > maxBytes) return fail();
  return payload;
}

// One explicit action, fresh identity checks before and after collection and
// immediately before sharing. Session change cancels the same delivery signal.
export async function shareDeviceSermonExport(owner: string, onPhase: (phase: ExportDeliveryPhase) => void, signal?: AbortSignal) {
  const controller = new AbortController();
  let unsubscribe: (() => void) | undefined;
  const cancel = () => controller.abort();
  const active = () => { if (controller.signal.aborted || signal?.aborted) fail(); };
  let sameLogin: ReturnType<typeof trackLogin> | undefined;
  async function read<T>(work: () => Promise<T>): Promise<T> {
    active();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + 15000;
    let interrupt: () => void;
    const interrupted = new Promise<never>((_, reject) => {
      interrupt = () => reject(new Error('device_recording_export_unavailable'));
      controller.signal.addEventListener('abort', interrupt, { once: true });
      timer = setTimeout(interrupt, 15000);
    });
    try {
      const result = await Promise.race([interrupted, work()]);
      if (Date.now() >= until) fail();
      active();
      return result;
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', interrupt!);
    }
  }
  const checkLogin = async () => {
    const { data, error } = await read(() => supabase.auth.getSession());
    const login = data.session;
    if (error || !login?.access_token || login.user.id !== owner || (sameLogin && !sameLogin(login))) return fail();
    sameLogin ??= trackLogin(login);
  };
  const identity = async () => {
    const { data, error } = await read(() => supabase.auth.getUser());
    if (error || data?.user?.id !== owner) fail();
    await checkLogin();
  };
  try {
    active();
    if (!UUID.test(owner)) return fail();
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session || session.user.id !== owner || (sameLogin && !sameLogin(session))) cancel();
      else sameLogin ??= trackLogin(session);
    });
    unsubscribe = () => subscription.unsubscribe();
    await checkLogin();
    await identity();
    const data = await read(() => collectDeviceSermonExport(owner));
    await identity();
    // Let the native share settle before cleanup, even if the caller
    // leaves. Only the checks before handoff have a deadline.
    return await deliverDataExport(data, onPhase, controller.signal, checkLogin);
  } catch {
    return fail();
  } finally {
    signal?.removeEventListener('abort', cancel);
    try { unsubscribe?.(); } catch { /* sanitize adapter errors */ }
  }
}
