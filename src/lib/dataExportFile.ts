import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type ExportDeliveryResult = 'completed' | 'cancelled';
export type ExportDeliveryPhase = 'file' | 'share';

export class ExportFileError extends Error {
  constructor(message: string, readonly code: 'export_file_unavailable' | 'export_cache_cleanup_failed' = 'export_file_unavailable') {
    super(message);
  }
}

const PREPARE_ERROR = 'We could not prepare the file on this device. Please try again.';
const CLEANUP_ERROR = 'We could not remove a temporary export file. Please reopen the app and try again.';
// Only our exact root-level export filenames, including the earlier date-only
// format. Never recurse into recordings, documents, secure storage or other caches.
const EXPORT_FILE = /^solapath-data-export-\d{4}-\d{2}-\d{2}(?:-[0-9a-f]{32})?\.json$/;
const activeFiles = new Set<string>();
let cleanupQueue: Promise<void> = Promise.resolve();

function serializeCleanup(work: () => Promise<void>): Promise<void> {
  const result = cleanupQueue.then(work);
  cleanupQueue = result.catch(() => undefined);
  return result;
}

async function removeExportFile(path: string): Promise<void> {
  try {
    await Filesystem.deleteFile({ path, directory: Directory.Cache });
  } catch (error) {
    // The OS may already have purged Cache. Only the documented missing-file
    // code is idempotent success; permission/bridge/I/O failures stay failures.
    if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'OS-PLUG-FILE-0008') {
      throw new ExportFileError(CLEANUP_ERROR, 'export_cache_cleanup_failed');
    }
  }
}

export async function cleanupDataExportCache(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  return serializeCleanup(async () => {
    try {
      // A stalled passive listing must not hold the cleanup queue forever.
      // A timed-out listing has no continuation that can unlink files.
      const { files } = await inspectFile(() => Filesystem.readdir({ path: '', directory: Directory.Cache }));
      for (const file of files) {
        if (file.type === 'file' && EXPORT_FILE.test(file.name) && !activeFiles.has(file.name)) {
          await removeExportFile(file.name);
        }
      }
    } catch {
      throw new ExportFileError(CLEANUP_ERROR, 'export_cache_cleanup_failed');
    }
  });
}

function buildExportFileName(): string {
  // A late native write from a cancelled export must not overwrite another
  // account's newly prepared file. Do not put account identifiers in filenames.
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  return `solapath-data-export-${new Date().toISOString().slice(0, 10)}-${nonce}.json`;
}

// Native bridges can spell the same absolute path as file:/ or file:///.
// Only hand Share a local file URL for this export, never a link or a query.
function localExportUri(value: unknown, name: string): string {
  if (typeof value !== 'string' || !/^file:\/(?:\/\/)?[^/]/.test(value) ||
      /[?#\\]/.test(value) || Array.from(value).some(c => c.charCodeAt(0) < 32) || !value.endsWith('/' + name)) throw new ExportFileError(PREPARE_ERROR);
  const url = new URL(value);
  if (url.host || url.protocol !== 'file:') throw new ExportFileError(PREPARE_ERROR);
  return url.href;
}

// Time out only passive verification. Do not unlink a file while a native
// write or share is pending. A late read has no continuation that can share.
async function inspectFile<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const deadline = Date.now() + 15_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => {};
  try {
    const interrupted = new Promise<never>((_, reject) => {
      stop = () => reject(new ExportFileError(PREPARE_ERROR));
      signal?.addEventListener('abort', stop, { once: true });
      timer = setTimeout(stop, 15_000);
    });
    const result = await Promise.race([interrupted, Promise.resolve().then(() => {
      if (signal?.aborted) throw new ExportFileError(PREPARE_ERROR);
      return work();
    })]);
    if (signal?.aborted || Date.now() >= deadline) throw new ExportFileError(PREPARE_ERROR);
    return result;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

export async function deliverDataExport(
  data: Record<string, unknown>,
  onPhase: (phase: ExportDeliveryPhase) => void,
  signal?: AbortSignal,
  beforeShare?: () => Promise<void>,
): Promise<ExportDeliveryResult> {
  const checkActive = () => {
    if (signal?.aborted) throw new ExportFileError(PREPARE_ERROR);
  };
  checkActive();
  const fileName = buildExportFileName();
  // The collectors measure compact JSON. Keep readable indentation when it
  // fits and preserve the complete data when indentation alone exceeds the cap.
  const cap = 25 * 1024 * 1024;
  const encoder = new TextEncoder();
  let json = JSON.stringify(data, null, 2);
  let bytes = encoder.encode(json).byteLength;
  if (bytes > cap) {
    json = JSON.stringify(data);
    bytes = encoder.encode(json).byteLength;
    if (bytes > cap) throw new ExportFileError(PREPARE_ERROR);
  }

  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      checkActive();
      if (beforeShare) await beforeShare();
      checkActive();
      link.click();
    }
    finally { URL.revokeObjectURL(url); }
    return 'completed';
  }

  // Registration precedes the first await so a concurrent startup/resume sweep
  // cannot delete a file whose native write or share operation is still pending.
  activeFiles.add(fileName);
  let writeAttempted = false;
  try {
    await cleanupDataExportCache();
    onPhase('file');
    checkActive();
    let fileUri: string;
    try {
      writeAttempted = true;
      const written = await Filesystem.writeFile({
        path: fileName, data: json, directory: Directory.Cache, encoding: Encoding.UTF8,
      });
      checkActive();
      fileUri = localExportUri(written?.uri, fileName);
      const source = { path: fileName, directory: Directory.Cache };
      const info = await inspectFile(() => Filesystem.stat(source), signal);
      checkActive();
      if (info.type !== 'file' || info.size !== bytes || localExportUri(info.uri, fileName) !== fileUri) throw new ExportFileError(PREPARE_ERROR);
      // Matching byte counts cannot detect a stale file of the same length.
      const copy = await inspectFile(() => Filesystem.readFile({ ...source, encoding: Encoding.UTF8 }), signal);
      checkActive();
      if (copy.data !== json) throw new ExportFileError(PREPARE_ERROR);
    } catch { throw new ExportFileError(PREPARE_ERROR); }

    if (beforeShare) await beforeShare();
    checkActive();
    onPhase('share');
    checkActive();
    try {
      await Share.share({ title: 'SOLAPATH data export', files: [fileUri], dialogTitle: 'Save your SOLAPATH data' });
      checkActive();
      return 'completed';
    } catch (err) {
      checkActive();
      const message = err instanceof Error ? err.message : '';
      if (message === 'Share canceled' || message === 'Share cancelled') return 'cancelled';
      throw new ExportFileError('We could not open the share sheet. Please try again.');
    }
  } finally {
    // Wait for the share promise to settle before unlinking its source file.
    // A delivered copy cannot be recalled. An interrupted process is swept on
    // next launch/resume. Failed cleanup is surfaced and blocks the next delivery.
    try {
      if (writeAttempted) await serializeCleanup(() => removeExportFile(fileName));
    } finally { activeFiles.delete(fileName); }
  }
}
