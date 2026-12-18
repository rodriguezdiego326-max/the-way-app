import { supabase } from '@/lib/supabase';
import { isSermonAccountErasureActive } from '@/lib/sermonRecordingStore';
import { cancelTranscriptionJob, type TranscriptionJob } from '@/lib/sermonTranscription';
import { forgetRecovery, listRecovery, pendingDispatch, rememberRecovery, setPendingDispatch, type RecoveryEntry } from '@/lib/transcriptionRecoveryJournal';

// A live mount owns its job until it settles. Foreground/reopen recovery may
// close abandoned jobs only; it cannot race an in-process upload or export.
const live = new Set<string>();
const recovering = new Map<string, { owner: string; recordingId: string; work: Promise<boolean> }>();
export function beginDurableJob(job: TranscriptionJob, owner: string) {
  if (isSermonAccountErasureActive(owner)) throw new Error('Recording erasure pending');
  rememberRecovery(localStorage, owner, job.recordingId, job.jobId);
  live.add(job.jobId);
  job.ownerId = owner;
  job.token = job.jobId;
  job.durability = {
    pending: () => pendingDispatch(localStorage, owner, job.jobId),
    mark: part => setPendingDispatch(localStorage, owner, job.jobId, part),
  };
}
export function releaseDurableJob(job: TranscriptionJob, complete: boolean) {
  try {
    if (complete && job.ownerId) forgetRecovery(localStorage, job.ownerId, job.jobId);
  } finally {
    // A failed journal update must not strand a settled job in the live set.
    live.delete(job.jobId);
  }
}
function recoverEntry(owner: string, entry: RecoveryEntry): Promise<boolean> {
  if (live.has(entry.jobId)) return Promise.resolve(false);
  const existing = recovering.get(entry.jobId);
  if (existing) {
    return existing.owner === owner && existing.recordingId === entry.recordingId
      ? existing.work : Promise.resolve(false);
  }
  const work = (async () => {
    // A late foreground event can belong to a previous login. Check before
    // calling native cancellation, which can remove parts even without a session.
    const stillOwned = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        return !error && data.session?.user.id === owner && !live.has(entry.jobId) &&
          listRecovery(localStorage, owner).some(row =>
            row.jobId === entry.jobId && row.recordingId === entry.recordingId);
      } catch { return false; }
    };
    if (!await stillOwned()) return false;
    const job: TranscriptionJob = { ownerId: owner, recordingId: entry.recordingId,
      jobId: entry.jobId, token: entry.jobId, parts: [], texts: [], cancelled: true };
    // Never retry transcription after restart. Close the exact abandoned job,
    // including its deterministic native folder; saved local transcripts survive.
    if (!await cancelTranscriptionJob(job) || !await stillOwned()) return false;
    forgetRecovery(localStorage, owner, entry.jobId);
    return true;
  })();
  recovering.set(entry.jobId, { owner, recordingId: entry.recordingId, work });
  void work.finally(() => recovering.delete(entry.jobId)).catch(() => undefined);
  return work;
}
export async function recoverRecording(owner: string, recordingId: string): Promise<boolean> {
  const entry = listRecovery(localStorage, owner).find(e => e.recordingId === recordingId);
  return !entry || recoverEntry(owner, entry);
}
export async function recoverAbandonedJobs(owner: string): Promise<void> {
  const entries = listRecovery(localStorage, owner).filter(e => !live.has(e.jobId)).slice(0, 10);
  for (const entry of entries) {
    if (!await recoverEntry(owner, entry)) break;
  }
}
