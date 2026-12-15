import { Share } from '@capacitor/share';
import { supabase } from '@/lib/supabase';
import { isSermonRecorderAvailable, sermonRecorderNative } from '@/lib/sermonRecorderNative';
import { readOwnedAudioExportBinding } from '@/lib/sermonRecordingStore';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_ORIGINAL_AUDIO_EXPORT_BYTES = 250 * 1024 * 1024;
let busy = false;
export function isOriginalAudioExportBusy(): boolean { return busy; }
export class OriginalAudioExportError extends Error {
  constructor(readonly code: 'unavailable' | 'cleanup_failed') { super('original_audio_export_' + code); }
}
export async function cleanupOriginalAudioExports() {
  if (isSermonRecorderAvailable()) await sermonRecorderNative.cleanupAbandonedOriginalAudioExports();
}

function checkedUri(value: unknown, token: string): string {
  if (typeof value !== 'string' || /%(?:2f|5c|2e)/i.test(value)) throw new OriginalAudioExportError('unavailable');
  const url = new URL(value);
  const parts = decodeURIComponent(url.pathname).split('/');
  if (url.protocol !== 'file:' || url.host || url.username || url.password || url.search || url.hash ||
      parts.some(part => part === '..' || part === '.') ||
      parts.at(-1) !== 'solapath-audio-' + token + '.m4a' ||
      !/^SermonAudioExports(?:-[0-9a-f]{12})?$/.test(parts.at(-2) ?? '')) throw new OriginalAudioExportError('unavailable');
  return value;
}

// One explicit selected recording. Authorization remains live during native
// preparation, then rechecks the owner and exact binding before opening Share.
// Once the OS receives a file, an outside copy cannot be recalled.
export async function shareOriginalAudio(owner: string, recordingId: string, signal?: AbortSignal): Promise<'completed' | 'cancelled'> {
  if (busy || !UUID.test(owner) || !UUID.test(recordingId) || !isSermonRecorderAvailable() || signal?.aborted) {
    throw new OriginalAudioExportError('unavailable');
  }
  const controller = new AbortController();
  const token = crypto.randomUUID();
  busy = true;
  let unsubscribe: (() => void) | undefined;
  let attempted = false;
  let result: 'completed' | 'cancelled' | undefined;
  const cancel = () => controller.abort();
  const active = () => {
    if (controller.signal.aborted || signal?.aborted) throw new OriginalAudioExportError('unavailable');
  };
  const identity = async () => {
    active();
    const { data, error } = await supabase.auth.getUser();
    active();
    if (error || data?.user?.id !== owner) throw new OriginalAudioExportError('unavailable');
  };
  try {
    signal?.addEventListener('abort', cancel, { once: true });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id !== owner) cancel();
    });
    unsubscribe = () => subscription.unsubscribe();
    await identity();
    const fileName = await readOwnedAudioExportBinding(owner, recordingId);
    await identity();
    active();
    attempted = true;
    const prepared = await sermonRecorderNative.prepareOriginalAudioExport({ fileName, token });
    active();
    if (!Number.isSafeInteger(prepared.sizeBytes) || prepared.sizeBytes <= 0 ||
        prepared.sizeBytes > MAX_ORIGINAL_AUDIO_EXPORT_BYTES) throw new OriginalAudioExportError('unavailable');
    const uri = checkedUri(prepared.uri, token);
    await identity();
    if (await readOwnedAudioExportBinding(owner, recordingId) !== fileName) throw new OriginalAudioExportError('unavailable');
    await identity();
    active();
    try {
      await Share.share({ title: 'SOLAPATH', files: [uri] });
      active();
      result = 'completed';
    } catch (error) {
      active();
      const message = error instanceof Error ? error.message : '';
      if (message === 'Share canceled' || message === 'Share cancelled') result = 'cancelled';
      else throw new OriginalAudioExportError('unavailable');
    }
  } catch { result = undefined; }
  let cleanupFailed = false;
  // Do not unlink a file while the native share promise is still pending.
  // Failed removal must surface and next foreground/export attempts sweep it.
  try {
    if (attempted) {
      try { await sermonRecorderNative.cleanupOriginalAudioExport({ token }); }
      catch { cleanupFailed = true; }
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    try { unsubscribe?.(); } catch { /* sanitized */ }
    busy = false;
  }
  if (cleanupFailed) throw new OriginalAudioExportError('cleanup_failed');
  if (!result) throw new OriginalAudioExportError('unavailable');
  return result;
}
