import { sermonRecorderNative } from '@/lib/sermonRecorderNative';
import { finishSermonCapture, listSermonCaptureIntents, listSermonDeletions, isSermonAccountErasureActive, type SermonCaptureIntent } from '@/lib/sermonRecordingStore';

/** No enumeration of original audio files. Only exact, owner-bound pending names
 * may be inspected or adopted. Missing/unreadable files are preserved for review.
 */
export async function recoverSermonCaptures(owner: string, stillOwner: () => Promise<boolean>) {
  let recovered = 0, unresolved = 0;
  for (const intent of await listSermonCaptureIntents(owner)) {
    if (!await stillOwner()) break;
    try {
      const result = await sermonRecorderNative.inspectInterruptedRecording({ fileName: intent.fileName });
      if (!await stillOwner()) break;
      if (result.state === 'readable') {
        await finishSermonCapture(intent, result.durationMs);
        recovered++;
      } else if (result.state !== 'active') unresolved++;
    } catch { unresolved++; }
  }
  return { recovered, unresolved };
}

export type SermonCaptureCandidate = {
  intent: SermonCaptureIntent;
  state: 'readable' | 'missing' | 'unreadable' | 'unavailable';
  durationMs?: number;
};

// Inspection is not consent. Never adopt or remove an original on list load.
export async function inspectSermonCaptureCandidates(owner: string, stillOwner: () => Promise<boolean>): Promise<SermonCaptureCandidate[]> {
  if (!await stillOwner() || isSermonAccountErasureActive(owner)) return [];
  const pending = await listSermonDeletions(owner);
  const candidates: SermonCaptureCandidate[] = [];
  for (const intent of await listSermonCaptureIntents(owner)) {
    if (!await stillOwner() || isSermonAccountErasureActive(owner)) return [];
    if (intent.profileId !== owner || pending.some(row => row.id === intent.id)) continue;
    try {
      const status = await sermonRecorderNative.inspectInterruptedRecording({ fileName: intent.fileName });
      if (!await stillOwner() || isSermonAccountErasureActive(owner)) return [];
      if (status.state === 'active') continue;
      if (status.state === 'readable' && Number.isSafeInteger(status.durationMs) && status.durationMs > 0) {
        candidates.push({ intent, state: 'readable', durationMs: status.durationMs });
      } else {
        candidates.push({ intent, state: status.state === 'missing' || status.state === 'unreadable' ? status.state : 'unavailable' });
      }
    } catch { candidates.push({ intent, state: 'unavailable' }); }
  }
  return await stillOwner() && !isSermonAccountErasureActive(owner) ? candidates : [];
}

export async function recoverSelectedSermonCapture(owner: string, id: string, stillOwner: () => Promise<boolean>) {
  if (!await stillOwner() || isSermonAccountErasureActive(owner)) throw new Error('Capture owner changed');
  const intent = (await listSermonCaptureIntents(owner)).find(row => row.id === id && row.profileId === owner);
  const pending = await listSermonDeletions(owner);
  if (!intent || pending.some(row => row.id === id) || !await stillOwner() || isSermonAccountErasureActive(owner)) throw new Error('Capture recovery unavailable');
  const status = await sermonRecorderNative.inspectInterruptedRecording({ fileName: intent.fileName });
  if (status.state !== 'readable' || !Number.isSafeInteger(status.durationMs) || status.durationMs <= 0 ||
      !await stillOwner() || isSermonAccountErasureActive(owner)) throw new Error('Capture recovery unavailable');
  return finishSermonCapture(intent, status.durationMs);
}
