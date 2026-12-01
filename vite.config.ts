import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

// The offline Bible translations and cross-reference datasets (~22 MB of
// JSON) are emitted as static assets instead of JavaScript modules. Bundling
// them through Rollup exceeds the memory available in constrained build
// environments. At runtime they are fetched relative to BASE_URL, which works
// in both the browser and the Capacitor native shell, keeping them fully
// offline-capable. The files under src/data/ remain the canonical source;
// this plugin copies them into the build output verbatim.
function copyJsonDataAssets(): Plugin {
  const trees: Array<[string, string]> = [
    ['src/data/bible', 'bible'],
    ['src/data/crossrefs', 'crossrefs'],
  ];
  return {
    name: 'copy-json-data-assets',
    apply: 'build',
    generateBundle() {
      const root = process.cwd();
      const copyTree = (absSrc: string, outDir: string) => {
        for (const entry of fs.readdirSync(absSrc)) {
          const absEntry = path.join(absSrc, entry);
          if (fs.statSync(absEntry).isDirectory()) {
            copyTree(absEntry, `${outDir}/${entry}`);
          } else if (entry.endsWith('.json')) {
            this.emitFile({
              type: 'asset',
              fileName: `${outDir}/${entry}`,
              source: fs.readFileSync(absEntry),
            });
          }
        }
      };
      for (const [srcDir, outDir] of trees) {
        const absSrc = path.join(root, srcDir);
        if (!fs.existsSync(absSrc)) continue;
        copyTree(absSrc, outDir);
      }
    },
  };
}

// Capacitor's WKWebView loads assets from capacitor://localhost, a custom
// scheme whose handler does not return CORS headers. Vite emits crossorigin
// attributes on script/stylesheet tags, which forces a CORS fetch that fails
// silently in the native shell — the JS bundle never runs and the app shows
// a black screen. This plugin strips those attributes from the built HTML.
function stripCrossorigin(): Plugin {
  return {
    name: 'strip-crossorigin',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(/ crossorigin(="")?(?=[\s>])/gi, '');
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), stripCrossorigin(), copyJsonDataAssets()],
  // Capacitor loads assets from a relative path inside the native WebView.
  // Setting base to './' ensures asset paths work in both browser and native shell.
  base: './',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Redirect the Node.js "ws" package to a browser shim that uses
      // globalThis.WebSocket. @supabase/realtime-js only references "ws"
      // inside error-message strings, but this alias ensures any bare
      // "ws" specifier resolves safely in the browser/Capacitor bundle.
      ws: fileURLToPath(new URL('./src/shims/ws-browser.ts', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
