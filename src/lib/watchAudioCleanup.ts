import { recoverAbandonedJobs } from '@/lib/transcriptionRecovery';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { retryTerminalAudioCleanup } from '@/lib/transcriptionCleanupRetry';

export function watchAudioCleanup(owner: string): () => void {
  let disposed = false;
  const retry = () => {
    if (disposed) return;
    void recoverAbandonedJobs(owner).catch(() => console.warn('Interrupted transcription recovery remains pending'));
    void retryTerminalAudioCleanup(owner).catch(() => console.warn('Temporary audio cleanup remains pending'));
  };
  const visible = () => { if (document.visibilityState === 'visible') retry(); };
  window.addEventListener('online', retry);
  document.addEventListener('visibilitychange', visible);
  // iOS may resume the app without a WebView visibility transition.
  const listener = Capacitor.getPlatform() === 'ios'
    ? App.addListener('appStateChange', ({ isActive }) => { if (isActive) retry(); })
        .catch(() => undefined)
    : undefined;
  retry();
  return () => {
    disposed = true;
    window.removeEventListener('online', retry);
    document.removeEventListener('visibilitychange', visible);
    // A rapid sign-out can precede resolution of the native listener handle.
    void listener?.then(handle => handle?.remove()).catch(() => undefined);
  };
}
