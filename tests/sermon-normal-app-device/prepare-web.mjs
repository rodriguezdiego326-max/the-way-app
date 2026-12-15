import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { build } from 'vite';

const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const directory = resolve('tests/sermon-normal-app-device');
const origin = 'normal-recovery-' + source.slice(0, 12) + '.localhost';
// A hashed classic script can report a CSP or module-resource failure even
// when the normal recovery entry module never begins evaluating.
const diagnostics = `(() => {
  const note = stage => {
    globalThis.Capacitor?.nativePromise?.('SermonRecorder', 'probe',
      { command: 'simulatorNote', stage })?.catch(() => {});
  };
  globalThis.__solapathRecoveryNote = note;
  addEventListener('securitypolicyviolation', event => {
    if (event.effectiveDirective.startsWith('script-src')) note('script-blocked');
  });
  addEventListener('error', event => {
    if (event.target instanceof HTMLScriptElement && event.target.type === 'module') note('module-load-error');
    else if (event instanceof ErrorEvent) note('runtime-error');
  }, true);
  addEventListener('unhandledrejection', () => note('unhandled-rejection'));
  note('html-start');
  setTimeout(() => note('js-timer-fired'), 1000);
  requestAnimationFrame(() => note('js-frame-fired'));
})();`;
const diagnosticHash = createHash('sha256').update(diagnostics).digest('base64');

function replaceOnce(source, expected, replacement) {
  assert.equal(source.split(expected).length, 2, 'Unexpected recovery startup source');
  return source.replace(expected, () => replacement);
}
const policy = ["default-src 'none'", "connect-src 'self'", `script-src 'self' 'sha256-${diagnosticHash}'`,
  "style-src 'self' 'unsafe-inline'", "font-src 'self' data:", "img-src 'self' data: blob:",
  "media-src 'self' blob:", "frame-src 'none'", "worker-src 'none'", "form-action 'none'", "base-uri 'none'"].join('; ');

await build({
  mode: 'staging-recovery',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://offline.invalid'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('synthetic-normal-recovery'),
    '__RECOVERY_SOURCE__': JSON.stringify(source),
    '__RECOVERY_HOST__': JSON.stringify(origin),
  },
  build: { outDir: 'out/normal-app-device-web', emptyOutDir: true },
  plugins: [{
    name: 'isolated-normal-app-recovery',
    enforce: 'pre',
    resolveId(id, importer) {
      // Vite's alias plugin can resolve @/ before this pre-plugin runs.
      if (id.startsWith('.') && importer) id = resolve(dirname(importer), id);
      if (['@/lib/supabase', resolve('src/lib/supabase'), resolve('src/lib/supabase.ts'), '@supabase/supabase-js'].includes(id)) return resolve(directory, 'services.mjs');
      if (['@/lib/secureStorage', resolve('src/lib/secureStorage'), resolve('src/lib/secureStorage.ts')].includes(id)) return resolve(directory, 'credential-storage.mjs');
      if (id === '/normal-app-recovery-entry.mjs') return resolve(directory, 'entry.mjs');
    },
    generateBundle() {
      const modules = [...this.getModuleIds()];
      assert.ok(modules.includes(resolve(directory, 'credential-storage.mjs')), 'Missing refusing credential boundary');
      assert.ok(modules.includes(resolve(directory, 'services.mjs')), 'Missing synthetic service boundary');
      const unexpected = modules.filter(id => id.includes('/@aparajita/capacitor-secure-storage/') ||
        id.includes('/@supabase/') || id === resolve('src/lib/secureStorage.ts') ||
        id === resolve('src/lib/supabase.ts'));
      assert.deepEqual(unexpected, [], 'Production credential or backend dependency entered the isolated recovery app');
    },
    transform(code, id) {
      if (id.endsWith('/src/screens/SermonAssistantScreen.tsx')) {
        const checkpoints = [
          ['const remaining = await recoverSermonDeletions(profile.id, () => !cancelled);', 'deletion-recovery'],
          ['const pending = await listSermonDeletions(profile.id);', 'deletion-list'],
          ['const candidates = await inspectSermonCaptureCandidates(profile.id, stillOwner);', 'capture-list'],
          ['const rows = await listSermonRecordings(profile.id);', 'recording-metadata'],
        ];
        for (const [statement, stage] of checkpoints) {
          code = replaceOnce(code, statement,
            'globalThis.__solapathRecoveryNote?.("' + stage + '-started");\n' + statement +
            '\nglobalThis.__solapathRecoveryNote?.("' + stage + '-ready");');
        }
        return code;
      }
      if (id.endsWith('/src/lib/sermonCaptureRecovery.ts')) {
        const statement = 'const status = await sermonRecorderNative.inspectInterruptedRecording({ fileName: intent.fileName });';
        const start = code.indexOf('export async function inspectSermonCaptureCandidates');
        const end = code.indexOf('export async function recoverSelectedSermonCapture', start);
        assert.ok(start >= 0 && end > start, 'Unexpected recording candidate functions');
        const replacement = 'globalThis.__solapathRecoveryNote?.("recording-inspection-requested");\n      ' +
          statement + '\n      globalThis.__solapathRecoveryNote?.("recording-inspection-returned");';
        return code.slice(0, start) + replaceOnce(code.slice(start, end), statement, replacement) + code.slice(end);
      }
      if (id.endsWith('/src/lib/nativeInit.ts')) {
        // The generated app includes App and the restricted recorder. Preserve
        // the supported audio-export cleanup and foreground recheck.
        const removeExportImport = "    const { cleanupDataExportCache } = await import('@/lib/dataExportFile');\n";
        const removeExportCall = '      void cleanupDataExportCache().catch(() => undefined);\n';
        const unsupported = code.indexOf("  try {\n    const { StatusBar, Style }");
        const functionEnd = code.indexOf('\n}\n\n/** Returns true', unsupported);
        assert.ok(unsupported >= 0 && functionEnd > unsupported, 'Unexpected native initialization layout');
        const supported = code.slice(0, unsupported).trimEnd() + code.slice(functionEnd);
        return replaceOnce(replaceOnce(supported, removeExportImport, ''), removeExportCall, '');
      }
      if (id.endsWith('/src/lib/customEncoderGateway.ts')) {
        const original = 'await CapacitorHttp.request(';
        assert.equal(code.split(original).length, 2, 'Unexpected encoder native network entry point');
        return code.replace(original, 'await ((_: unknown) => Promise.reject(new Error("Offline fixture")))(');
      }
    },
    transformIndexHtml: { order: 'pre', handler(html) {
      const entry = /<script type="module" src="\/src\/main\.tsx"><\/script>/g;
      assert.equal([...html.matchAll(entry)].length, 1, 'Normal application entry point changed');
      return html.replace(/<link[^>]+(?:href="https?:[^"]*")[^>]*>\s*/gi, '')
        .replace(/<meta[^>]+(?:http-equiv="Content-Security-Policy"|content="https?:[^"]*")[^>]*>\s*/gi, '')
        .replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="${policy}">\n<script>${diagnostics}</script>`)
        .replace(entry, '<script type="module" src="/normal-app-recovery-entry.mjs"></script>');
    } },
  }],
});
const html = readFileSync('out/normal-app-device-web/index.html', 'utf8');
assert.ok(html.includes(policy));
assert.ok(html.includes(`<script>${diagnostics}</script>`), 'Diagnostic script bytes must match the CSP hash');
assert.doesNotMatch(html, /<(?:script|link)[^>]*(?:src|href)=["']https?:/i);
