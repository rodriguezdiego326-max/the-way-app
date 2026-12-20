import { trackLogin } from './sameLogin';
import { supabase } from '@/lib/supabase';
import { DataExportError } from '@/lib/dataExport';
import { listRecovery } from '@/lib/transcriptionRecoveryJournal';
import { exportCleanupQueue } from '@/lib/transcriptionCleanupQueue';

type Collector = (owner: string, signal?: AbortSignal) => Promise<Record<string, unknown>>;
// Additive, versioned local-device extension; hosted schema/category counts are unchanged.
export async function exportWithCleanupQueue(collect: Collector, owner: string, signal?: AbortSignal, original?: ReturnType<typeof trackLogin>): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  let unsubscribe: (() => void) | undefined;
  const detach = () => {
    const release = unsubscribe;
    unsubscribe = undefined;
    try { release?.(); } catch { /* sanitized */ }
  };
  const cancel = () => {
    controller.abort();
    detach();
  };
  // A cancelled download never waits for an unresponsive reader. Keep the
  // full collection uncapped here because it can span many authorized pages.
  async function read<T>(start: () => Promise<T>, identityCheck = false): Promise<T> {
    const local = controller.signal;
    if (local.aborted) throw new DataExportError();
    const deadline = Date.now() + 15_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interrupt: () => void;
    const stopped = new Promise<never>((_, reject) => {
      interrupt = () => reject(new DataExportError());
      local.addEventListener('abort', interrupt, { once: true });
      if (identityCheck) timer = setTimeout(cancel, 15_000);
    });
    try {
      const result = await Promise.race([stopped, start()]);
      if (local.aborted || (identityCheck && Date.now() >= deadline)) throw new DataExportError();
      return result;
    } finally {
      clearTimeout(timer);
      local.removeEventListener('abort', interrupt!);
    }
  }
  const currentSession = async () => {
    const { data, error } = await read(() => supabase.auth.getSession(), true);
    if (controller.signal.aborted || error || data?.session?.user.id !== owner) throw new DataExportError();
    return data.session;
  };
  let sameLogin: ReturnType<typeof trackLogin>;
  const identity = async () => {
    if (controller.signal.aborted) throw new DataExportError();
    const { data, error } = await read(() => supabase.auth.getUser(), true);
    if (controller.signal.aborted || error || data?.user?.id !== owner) throw new DataExportError();
    if (!sameLogin(await currentSession())) throw new DataExportError();
  };
  try {
    if (signal?.aborted) throw new DataExportError();
    signal?.addEventListener('abort', cancel, { once: true });
    // The screen also verifies continuity before sharing. Stop the collector
    // itself when the original login is replaced, even for the same profile.
    const initial = await currentSession();
    sameLogin = original ?? trackLogin(initial);
    if (!sameLogin(initial)) throw new DataExportError();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!sameLogin(session)) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    if (controller.signal.aborted) detach();
    await identity();
    const base = await read(() => collect(owner, controller.signal));
    await identity();
    if (Object.prototype.hasOwnProperty.call(base, 'local_device_data')) throw new DataExportError();
    const jobs = exportCleanupQueue(localStorage, owner);
    const recovery = listRecovery(localStorage, owner).map(e => ({
      recording_id: e.recordingId, job_id: e.jobId, pending_part: e.pendingPart,
    }));
    const result = { ...base, local_device_data: { schema_version: 1, scope: 'this_device_only',
      pending_completed_transcription_cleanup: jobs,
      ...(recovery.length ? { pending_transcription_recovery: recovery } : {}) } };
    if (new TextEncoder().encode(JSON.stringify(result)).length > 25 * 1024 * 1024) throw new DataExportError();
    await identity();
    return result;
  } catch { throw new DataExportError(); }
  finally { signal?.removeEventListener('abort', cancel); detach(); }
}
