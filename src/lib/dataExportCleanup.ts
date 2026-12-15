import { supabase } from '@/lib/supabase';
import { DataExportError } from '@/lib/dataExport';
import { listRecovery } from '@/lib/transcriptionRecoveryJournal';
import { exportCleanupQueue } from '@/lib/transcriptionCleanupQueue';

type Collector = (owner: string, signal?: AbortSignal) => Promise<Record<string, unknown>>;
// Additive, versioned local-device extension; hosted schema/category counts are unchanged.
export async function exportWithCleanupQueue(collect: Collector, owner: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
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
  const identity = async () => {
    if (controller.signal.aborted) throw new DataExportError();
    const { data, error } = await supabase.auth.getUser();
    if (controller.signal.aborted || error || data?.user?.id !== owner) throw new DataExportError();
  };
  try {
    if (signal?.aborted) throw new DataExportError();
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== owner) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    await identity();
    const base = await collect(owner, controller.signal);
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
