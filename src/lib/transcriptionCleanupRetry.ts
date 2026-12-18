import { supabase } from '@/lib/supabase';
import { rememberTerminalCleanup, retryTerminalCleanup } from '@/lib/transcriptionCleanupQueue';
import { removeTemporaryCloudAudio } from '@/lib/transcriptionTempCleanup';
const BUCKET = 'sermon-transcription-temp';
async function currentOwner(): Promise<string | null> {
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.user.id ?? null;
}
export function queueTerminalAudioCleanup(owner: string, job: string): void {
  rememberTerminalCleanup(localStorage, owner, job);
}
export async function removeCloudAudio(owner: string, job: string): Promise<void> {
  const store = supabase.storage.from(BUCKET);
  const check = async () => { if (await currentOwner() !== owner) throw new Error('Cleanup account changed'); };
  await removeTemporaryCloudAudio({
    list: async (path, options) => { await check(); return store.list(path, options); },
    remove: async paths => { await check(); return store.remove(paths); },
  }, owner, job);
  // A session change can make the last listing appear empty.
  await check();
}

export async function retryTerminalAudioCleanup(owner: string): Promise<void> {
  await retryTerminalCleanup(localStorage, owner, currentOwner, job => removeCloudAudio(owner, job));
}
