// Offline audit only: native filesystem, synthetic data, no Auth/network client.
import { Filesystem as Native, Directory, Encoding } from '@capacitor/filesystem';
export { Native, Directory, Encoding };
export const payload = { schema: 'offline-native-cache-audit', records: [{ value: 'SYNTHETIC_EXPORT_ONLY' }] };
export const audit = {
  mode: '', lastPath: '', sequence: 0,
  controller: new AbortController(),
  sweep: async (): Promise<void> => { throw new Error('sweep_not_initialized'); },
};
export function requireThat(ok: unknown): asserts ok { if (!ok) throw new Error('native_cache_audit_assertion'); }
export async function checkpoint(stage: string, details: Record<string, unknown> = {}): Promise<void> {
  const sequence = ++audit.sequence;
  await Native.writeFile({ path: 'cache-audit/state.json', directory: Directory.Documents,
    encoding: Encoding.UTF8, data: JSON.stringify({ sequence, stage, ...details }) });
  const until = Date.now() + 60000;
  while (Date.now() < until) {
    try {
      const file = await Native.readFile({ path: 'cache-audit/ack.json', directory: Directory.Documents, encoding: Encoding.UTF8 });
      if (JSON.parse(String(file.data)).sequence === sequence) return;
    } catch { /* The independent host has not acknowledged this checkpoint. */ }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('native_cache_audit_checkpoint_timeout');
}
