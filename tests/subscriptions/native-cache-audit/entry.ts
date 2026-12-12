import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { cleanupDataExportCache, deliverDataExport, ExportFileError } from '../../../src/lib/dataExportFile';
import { Native, Directory, Encoding, audit, payload, checkpoint, requireThat } from './control';

const denied = () => { throw new Error('offline_audit_network_disabled'); };
globalThis.fetch = denied;
Object.defineProperty(globalThis, 'XMLHttpRequest', { value: class { constructor() { denied(); } } });
Object.defineProperty(globalThis, 'WebSocket', { value: class { constructor() { denied(); } } });
Object.defineProperty(globalThis, 'EventSource', { value: class { constructor() { denied(); } } });
Object.defineProperty(navigator, 'sendBeacon', { value: denied });
window.open = denied;

async function run() {
  requireThat(Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios');
  await SplashScreen.hide();
  audit.sweep = cleanupDataExportCache;
  await cleanupDataExportCache();
  await checkpoint('ready', { nativePlatform: 'ios', network: 'disabled' });
  const cases = [
    ['completion', 'completed'], ['cancel', 'cancelled'], ['share_error', 'error'],
    ['partial_write', 'error'], ['stat_error', 'error'], ['abort_share', 'error'],
    ['active_sweep', 'completed'], ['cleanup_failure', 'cleanup_error'],
  ];
  for (const [mode, expected] of cases) {
    audit.mode = mode; audit.lastPath = ''; audit.controller = new AbortController();
    const phases: string[] = []; let result: string = '', code = '';
    try { result = await deliverDataExport(payload, phase => phases.push(phase), audit.controller.signal); }
    catch (error) {
      requireThat(error instanceof ExportFileError);
      code = error.code;
      result = code === 'export_cache_cleanup_failed' ? 'cleanup_error' : 'error';
    }
    requireThat(result === expected);
    requireThat(phases[0] === 'file');
    requireThat(phases.includes('share') === !['partial_write', 'stat_error'].includes(mode));
    await checkpoint(mode + '_settled', { result, code, fileName: audit.lastPath });
    if (mode === 'cleanup_failure') {
      audit.mode = ''; await cleanupDataExportCache();
      await checkpoint('cleanup_recovery_settled', { result: 'cleaned' });
    }
  }
  // The host terminates this process while the source file is still pending.
  audit.mode = 'interrupted'; audit.controller = new AbortController();
  await deliverDataExport(payload, () => undefined, audit.controller.signal);
  throw new Error('host_did_not_interrupt_process');
}
void run().catch(async () => {
  await Native.writeFile({ path: 'cache-audit/state.json', directory: Directory.Documents,
    encoding: Encoding.UTF8, data: JSON.stringify({ sequence: ++audit.sequence, stage: 'FAILED' }) });
});
