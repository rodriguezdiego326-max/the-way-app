import { supabase } from '@/lib/supabase';
import { sermonRecorderNative } from '@/lib/sermonRecorderNative';
import { discardServerTranscript } from '@/lib/sermonTranscription';
import { recoverRecording } from '@/lib/transcriptionRecovery';
import { beginSermonDeletion, completeSermonDeletion, listSermonCaptureIntents, listSermonDeletions, markSermonDeletionRemoteClosed, type SermonDeletionIntent } from '@/lib/sermonRecordingStore';

const active = new Set<string>();
async function sameOwner(owner: string, stillActive: () => boolean) {
  if (!stillActive()) throw new Error('Recording owner changed');
  const session = await supabase.auth.getSession();
  if (!stillActive() || session.error || session.data.session?.user.id !== owner) throw new Error('Recording owner changed');
}
export async function continueSermonDeletion(owner: string, id: string, kind: SermonDeletionIntent['kind'],
  stillActive: () => boolean, cancelLive?: () => Promise<void>, explicit = false, allowReadableCapture = false): Promise<void> {
  const key = owner + ':' + id;
  if (active.has(key)) throw new Error('Deletion already active');
  active.add(key);
  try {
    await sameOwner(owner, stillActive);
    if (!explicit && !(await listSermonDeletions(owner)).some(row => row.id === id && row.kind === kind)) throw new Error('Deletion not confirmed');
    // Pending recording permission or an active recorder must not be erased.
    if (kind === 'capture' && explicit) {
      if (!(await listSermonCaptureIntents(owner)).some(row => row.id === id && row.profileId === owner)) throw new Error('Capture owner mismatch');
      await sameOwner(owner, stillActive);
      const state = await sermonRecorderNative.inspectInterruptedRecording({ fileName: id + '.m4a' });
      if (!['missing', 'unreadable', 'readable'].includes(state.state)) throw new Error('Capture state unavailable');
      if (state.state === 'readable' && !allowReadableCapture) throw new Error('Capture still recoverable');
      await sameOwner(owner, stillActive);
    }
    const intent = await beginSermonDeletion(owner, id, kind);
    if (cancelLive) await cancelLive();
    await sameOwner(owner, stillActive);
    if (!intent.remoteClosed) {
      if (!await recoverRecording(owner, id)) throw new Error('Transcription cleanup pending');
      await sameOwner(owner, stillActive);
      await discardServerTranscript(id, owner);
      await sameOwner(owner, stillActive);
      await markSermonDeletionRemoteClosed(intent);
    }
    await sameOwner(owner, stillActive);
    // Revalidate exact file binding after asynchronous remote closure.
    const current = await beginSermonDeletion(owner, id, kind);
    if (!current.remoteClosed) throw new Error('Remote closure missing');
    await sameOwner(owner, stillActive);
    if (current.fileName) await sermonRecorderNative.deleteRecording({ fileName: current.fileName });
    await sameOwner(owner, stillActive);
    await completeSermonDeletion(current);
  } finally { active.delete(key); }
}
export async function recoverSermonDeletions(owner: string, stillActive: () => boolean): Promise<number> {
  const pending = await listSermonDeletions(owner);
  for (const row of pending.slice(0, 10)) {
    if (!stillActive()) break;
    try { await continueSermonDeletion(owner, row.id, row.kind, stillActive); }
    catch { /* retained for same-owner retry */ }
  }
  return (await listSermonDeletions(owner)).length;
}
