import { sermonRecorderNative } from '@/lib/sermonRecorderNative';
import { finishSermonCapture, listSermonCaptureIntents } from '@/lib/sermonRecordingStore';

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
