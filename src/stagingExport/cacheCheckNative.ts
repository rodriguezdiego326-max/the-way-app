import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { CACHE_CHECK_KEY, CACHE_CHECK_BUNDLE, type CacheCheckPort } from './cacheCheck';

const exportsPattern = /^solapath-data-export-\d{4}-\d{2}-\d{2}(?:-[a-f0-9]{32})?\.json$/;
const reportPattern = /^solapath-cache-check-report-[a-f0-9]{32}\.json$/;
const requireId = (id: string) => { if (!/^[a-f0-9]{32}$/.test(id)) throw Error('cache_check_unavailable'); };
const names = (id: string, date: string) => {
  requireId(id); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('cache_check_unavailable');
  return ['e', 'f'].map(prefix => `solapath-data-export-${date}-${prefix}${id.slice(1)}.json`);
};
const control = (id: string) => { requireId(id); return `solapath-cache-check-preserved-${id}.txt`; };
const body = (id: string) => `SOLAPATH_SYNTHETIC_CACHE_CHECK_ONLY:${id}`;
const missing = (e: unknown) => !!e && typeof e === 'object' && 'code' in e && e.code === 'OS-PLUG-FILE-0008';
async function remove(path: string, directory: Directory) {
  try { await Filesystem.deleteFile({ path, directory }); } catch (e) { if (!missing(e)) throw Error('cache_check_unavailable'); }
}
async function equal(path: string, directory: Directory, value: string): Promise<boolean> {
  try { const result = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 }); return result.data === value; }
  catch (e) { if (missing(e)) return false; throw Error('cache_check_unavailable'); }
}
async function count() {
  const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache });
  return files.filter(f => f.type === 'file' && exportsPattern.test(f.name)).length;
}
async function discardOwn(path: string, directory: Directory, value: string) {
  try {
    const result = await Filesystem.readFile({ path, directory, encoding: Encoding.UTF8 });
    if (result.data !== value) throw Error('cache_check_unavailable');
    await remove(path, directory);
  } catch (e) { if (!missing(e)) throw Error('cache_check_unavailable'); }
}
export const nativeCachePort: CacheCheckPort = {
  nativeIos: () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios',
  async appInfo() {
    const info = await App.getInfo();
    if (info.id !== CACHE_CHECK_BUNDLE) return info;
    // A report interrupted by process termination contains only diagnostic metadata.
    const { files } = await Filesystem.readdir({ path: '', directory: Directory.Cache });
    for (const file of files) if (file.type === 'file' && reportPattern.test(file.name)) await remove(file.name, Directory.Cache);
    return info;
  },
  load: () => localStorage.getItem(CACHE_CHECK_KEY),
  store: value => localStorage.setItem(CACHE_CHECK_KEY, value),
  clear: () => localStorage.removeItem(CACHE_CHECK_KEY),
  async plant(id, date) {
    if (await count() !== 0) throw Error('cache_check_unavailable');
    for (const directory of [Directory.Cache, Directory.Documents]) {
      try {
        const previous = await Filesystem.readFile({ path: control(id), directory, encoding: Encoding.UTF8 });
        if (previous.data !== body(id)) throw Error('cache_check_unavailable');
      } catch (e) { if (!missing(e)) throw Error('cache_check_unavailable'); }
      await Filesystem.writeFile({ path: control(id), directory, data: body(id), encoding: Encoding.UTF8 });
    }
    for (const path of names(id, date)) await Filesystem.writeFile({ path, directory: Directory.Cache, data: body(id), encoding: Encoding.UTF8 });
  },
  async seedCount(id, date) {
    if (await count() !== 2) return -1;
    for (const path of names(id, date)) if (!await equal(path, Directory.Cache, body(id))) return -1;
    const o = await this.observe(id);
    return o.cacheControl && o.documentControl ? 2 : -1;
  },
  async observe(id) { return { exports: await count(), cacheControl: await equal(control(id), Directory.Cache, body(id)), documentControl: await equal(control(id), Directory.Documents, body(id)) }; },
  async discard(id, date) {
    for (const path of names(id, date)) await discardOwn(path, Directory.Cache, body(id));
    for (const directory of [Directory.Cache, Directory.Documents]) await discardOwn(control(id), directory, body(id));
  },
  async invalidate(id) { await discardOwn(control(id), Directory.Cache, body(id)); },
  async saveReport(report, id) {
    requireId(id); const path = `solapath-cache-check-report-${id}.json`;
    try {
      const written = await Filesystem.writeFile({ path, directory: Directory.Cache, data: JSON.stringify(report, null, 2), encoding: Encoding.UTF8 });
      try { await Share.share({ title: 'SOLAPATH cache check', files: [written.uri] }); }
      catch (e) { if (!(e instanceof Error) || !['Share canceled', 'Share cancelled'].includes(e.message)) throw Error('cache_check_unavailable'); }
    } finally { await remove(path, Directory.Cache); }
  },
  now: () => new Date().toISOString(),
  randomId: () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''),
  pause: () => new Promise(resolve => setTimeout(resolve, 100)),
};
