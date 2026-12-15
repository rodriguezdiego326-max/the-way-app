import { supabase } from '@/lib/supabase';
import { acquireSermonAccountErasure, assertSermonAccountErased, listSermonCaptureIntents, stageSermonAccountErasure } from '@/lib/sermonRecordingStore';
import { continueSermonDeletion } from '@/lib/sermonDeletion';
import { recoverRecording } from '@/lib/transcriptionRecovery';
import { exportCleanupQueue } from '@/lib/transcriptionCleanupQueue';
import { retryTerminalAudioCleanup } from '@/lib/transcriptionCleanupRetry';
import { listRecovery } from '@/lib/transcriptionRecoveryJournal';
import { isSermonRecorderAvailable, sermonRecorderNative } from '@/lib/sermonRecorderNative';
import { cleanupOriginalAudioExports, isOriginalAudioExportBusy } from '@/lib/originalAudioExport';

export class SermonAccountErasureError extends Error {
  constructor() { super('device_recording_erasure_incomplete'); }
}

// Only called after explicit account deletion confirmation and validated token.
// Hold the owner guard through account closure; never use a different session
// or erase unknown/unowned files, or issue the server deletion on partial cleanup.
export async function withSermonAccountErasure<T extends { ok: boolean }>(
  owner: string, token: string, closeAccount: () => Promise<T>,
): Promise<T> {
  let release: ((confirmed?: boolean) => void) | undefined;
  let unsubscribe: (() => void) | undefined;
  let accountChanged = false;
  let confirmed = false;
  const stillActive = () => !accountChanged;
  const identity = async () => {
    if (!stillActive()) throw new SermonAccountErasureError();
    const session = await supabase.auth.getSession();
    if (!stillActive() || session.error || session.data.session?.user.id !== owner ||
        session.data.session.access_token !== token) throw new SermonAccountErasureError();
  };
  try {
    try {
      release = acquireSermonAccountErasure(owner);
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session?.user.id !== owner || session.access_token !== token) accountChanged = true;
      });
      unsubscribe = () => subscription.unsubscribe();
      await identity();
      if (isOriginalAudioExportBusy()) throw new SermonAccountErasureError();
      const native = isSermonRecorderAvailable();
      // Active microphone/pending permission must settle through the existing
      // recorder UI. A readable interrupted capture is explicitly included in
      // account erasure, not inferred from an unbound filename.
      const captures = await listSermonCaptureIntents(owner);
      if (captures.length > 1000 || (captures.length && !native)) throw new SermonAccountErasureError();
      for (const capture of captures) {
        await identity();
        const state = await sermonRecorderNative.inspectInterruptedRecording({ fileName: capture.fileName });
        if (!['missing', 'readable', 'unreadable'].includes(state.state)) throw new SermonAccountErasureError();
      }
      await identity();
      // Validate journal before staging any new destructive intent.
      listRecovery(localStorage, owner);
      exportCleanupQueue(localStorage, owner);
      // Atomic owner-bound journal, including known interrupted captures.
      const plans = await stageSermonAccountErasure(owner, native);
      // Even a known journal whose local recording no longer exists has exact
      // owner/job evidence. Close it without redispatch; unbound files stay.
      for (const entry of listRecovery(localStorage, owner)) {
        await identity();
        if (!await recoverRecording(owner, entry.recordingId)) throw new SermonAccountErasureError();
      }
      // Completed-job IDs are separate from the recovery journal. Drain only
      // exact owner-scoped jobs in the existing ten-item batches (max 100).
      for (let batch = 0; batch < 10; batch++) {
        const before = exportCleanupQueue(localStorage, owner).length;
        if (!before) break;
        await identity();
        await retryTerminalAudioCleanup(owner);
        await identity();
        if (exportCleanupQueue(localStorage, owner).length >= before) throw new SermonAccountErasureError();
      }
      if (exportCleanupQueue(localStorage, owner).length) throw new SermonAccountErasureError();
      for (const plan of plans) {
        await identity();
        await continueSermonDeletion(owner, plan.id, plan.kind, stillActive);
      }
      await identity();
      if (listRecovery(localStorage, owner).length || exportCleanupQueue(localStorage, owner).length || isOriginalAudioExportBusy()) throw new SermonAccountErasureError();
      await cleanupOriginalAudioExports();
      await assertSermonAccountErased(owner);
      await identity();
    } catch {
      throw new SermonAccountErasureError();
    }
    // Existing remote account request (including backend-defined retention)
    // is unchanged and is reached only after the local owner is verified clear.
    const result = await closeAccount();
    confirmed = result.ok;
    return result;
  } finally {
    try { unsubscribe?.(); } catch { /* sanitized */ }
    release?.(confirmed);
  }
}
