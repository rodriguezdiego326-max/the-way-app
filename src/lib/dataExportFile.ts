import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type ExportDeliveryResult = 'completed' | 'cancelled';
export type ExportDeliveryPhase = 'file' | 'share';

export class ExportFileError extends Error {}

function buildExportFileName(): string {
  // A late native write from a cancelled export must not overwrite another
  // account's newly prepared file. Do not put account identifiers in filenames.
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  return `solapath-data-export-${new Date().toISOString().slice(0, 10)}-${nonce}.json`;
}

export async function deliverDataExport(
  data: Record<string, unknown>,
  onPhase: (phase: ExportDeliveryPhase) => void,
  signal?: AbortSignal,
): Promise<ExportDeliveryResult> {
  const checkActive = () => {
    if (signal?.aborted) throw new ExportFileError('We could not prepare the file on this device. Please try again.');
  };
  checkActive();
  const fileName = buildExportFileName();
  const json = JSON.stringify(data, null, 2);

  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
    return 'completed';
  }

  onPhase('file');
  checkActive();
  let fileUri: string;
  try {
    const written = await Filesystem.writeFile({
      path: fileName,
      data: json,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    checkActive();
    fileUri = written.uri;
    await Filesystem.stat({ path: fileName, directory: Directory.Cache });
    checkActive();
  } catch {
    throw new ExportFileError('We could not prepare the file on this device. Please try again.');
  }

  onPhase('share');
  checkActive();
  try {
    await Share.share({
      title: 'SOLAPATH data export',
      files: [fileUri],
      dialogTitle: 'Save your SOLAPATH data',
    });
    return 'completed';
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/cancel/i.test(message)) return 'cancelled';
    throw new ExportFileError('We could not open the share sheet. Please try again.');
  }
}
