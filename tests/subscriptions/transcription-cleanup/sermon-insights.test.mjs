import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';

const dom = new JSDOM('<div id="root"></div>', { url: 'https://offline.invalid' });
for (const key of ['window', 'document', 'HTMLElement', 'Node']) {
  Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { createRoot } = await import('react-dom/client');
const require = createRequire(import.meta.url);
const fixtures = {
  '@/lib/i18n': `export const useLanguage = () => ({language: globalThis.insightsFixture.language});
    export const getStoredAppLanguage = () => 'en';`,
  '@/lib/supabase': `export const supabase = {auth: {getSession: () => globalThis.insightsFixture.session()}};`,
  '@/lib/sermonRecordingStore': `export const getSermonInsights = (...args) => globalThis.insightsFixture.read(...args);
    export const deleteSermonInsights = () => { globalThis.insightsFixture.saved = null; };
    export const getSermonTranscript = () => globalThis.insightsFixture.transcript;
    export const saveSermonInsights = (...args) => globalThis.insightsFixture.writes.push(args);`,
};
const bundle = await build({
  entryPoints: ['src/hooks/useSermonInsights.ts', 'src/lib/sermonInsights.ts'],
  outdir: 'unused',
  write: false,
  bundle: true,
  format: 'esm',
  platform: 'node',
  tsconfig: 'tsconfig.app.json',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': '"https://offline.invalid"',
    'import.meta.env.VITE_SUPABASE_ANON_KEY': '"fixture-key"',
    fetch: 'globalThis.insightsFixture.fetch',
  },
  plugins: [{
    name: 'offline-insights-fixtures',
    setup(builder) {
      builder.onResolve({ filter: /^react$/ }, ({ path }) => ({
        path: pathToFileURL(require.resolve(path)).href, external: true,
      }));
      builder.onResolve({ filter: /^@\// }, ({ path }) =>
        Object.hasOwn(fixtures, path) ? { path, namespace: 'fixture' } : undefined);
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({ contents: fixtures[path] }));
    },
  }],
});
async function load(name) {
  const file = bundle.outputFiles.find(({ path }) => path.endsWith(`/${name}.js`));
  return import(`data:text/javascript;base64,${Buffer.from(file.text).toString('base64')}`);
}
const { useSermonInsights } = await load('useSermonInsights');
const { transcriptFingerprint, SERMON_INSIGHTS_FAILURE_MESSAGE } = await load('sermonInsights');

const meta = { id: 'recording-a', profileId: 'owner-a', title: 'Generated sermon' };
const transcript = {
  recordingId: meta.id,
  text: 'Generated sermon text about returning to Scripture and reflecting on the passage. '.repeat(3),
  createdAt: '2026-12-15T16:00:00Z',
};
const insights = {
  summary: 'Generated summary.',
  mainPoints: [], scriptureReferences: [], applicationTakeaways: [], reflectionQuestions: [], limitations: [],
  generatedAt: '2026-12-15T16:01:00Z', modelVersion: 'synthetic',
};
const success = () => Response.json({ insights });

function fixture(t) {
  window.localStorage.clear();
  const state = {
    language: 'en', saved: null, reads: [], writes: [], requests: [], transcript,
    user: 'owner-a', respond: success,
    async read(id) { this.reads.push(id); return this.saved; },
    async session() { return { data: { session: { access_token: 'test-token', user: { id: this.user } } } }; },
  };
  state.fetch = async (url, init) => {
    state.requests.push({ url, init });
    return state.respond();
  };
  globalThis.insightsFixture = state;
  let current;
  function Harness(props) {
    current = useSermonInsights(props.meta, props.transcript, props.loaded);
    return null;
  }
  const root = createRoot(document.getElementById('root'));
  t.after(() => act(async () => root.unmount()));
  return {
    state,
    render: (props = {}) => act(async () => {
      root.render(createElement(Harness, { meta, transcript, loaded: true, ...props }));
    }),
    get current() { return current; },
  };
}
async function waitForLoad(fixture) {
  for (let step = 0; step < 50 && !fixture.current.loaded; step++) {
    await act(() => new Promise(resolve => setTimeout(resolve, 2)));
  }
  assert.equal(fixture.current.loaded, true);
}

after(() => dom.window.close());

test('loading a transcript preserves saved Insights and a language change keeps the saved result', async t => {
  const f = fixture(t);
  const saved = {
    recordingId: meta.id, insights, language: 'en',
    transcriptFingerprint: await transcriptFingerprint(transcript.text),
  };
  f.state.saved = saved;
  await f.render({ transcript: null, loaded: false });
  assert.deepEqual(f.state.reads, []);
  assert.equal(f.state.saved, saved);
  await f.render();
  await waitForLoad(f);
  assert.equal(f.current.record, saved);
  f.state.language = 'es';
  await f.render();
  assert.equal(f.current.record, null);
  f.state.language = 'en';
  await f.render();
  await waitForLoad(f);
  assert.equal(f.current.record, saved);
});

test('retry preserves the local transcript and sends only for the recording owner after consent', async t => {
  const f = fixture(t);
  await f.render();
  await waitForLoad(f);
  assert.equal(await f.current.generate(), false);
  await act(async () => f.current.grantConsent());
  f.state.user = 'owner-b';
  await act(async () => assert.equal(await f.current.generate(), false));
  assert.deepEqual(f.state.requests, []);
  f.state.user = 'owner-a';
  f.state.respond = () => { throw new Error('offline'); };
  await act(async () => assert.equal(await f.current.generate(), false));
  assert.equal(f.current.error, SERMON_INSIGHTS_FAILURE_MESSAGE);
  assert.equal(f.state.transcript, transcript);
  assert.deepEqual(f.state.writes, []);
  f.state.respond = success;
  await act(async () => assert.equal(await f.current.generate(), true));
  assert.equal(f.state.requests.length, 2);
  assert.equal(f.state.requests[1].init.headers.Authorization, 'Bearer test-token');
  assert.equal(f.state.writes[0][1], meta.profileId);
  assert.equal(f.state.writes[0][2], transcript);
  assert.deepEqual(f.current.record.insights, insights);
});

test('a transcript outside the Insights length limits stays available without dispatching a request', async t => {
  const f = fixture(t);
  await f.render({ transcript: { ...transcript, text: 'Short generated transcript.' } });
  await waitForLoad(f);
  await act(async () => f.current.grantConsent());
  assert.match(f.current.lengthIssue, /at least 200 characters/);
  assert.equal(await f.current.generate(), false);
  await f.render({ transcript: { ...transcript, text: 'a'.repeat(150001) } });
  await waitForLoad(f);
  assert.match(f.current.lengthIssue, /up to 150,000 characters/);
  assert.equal(await f.current.generate(), false);
  assert.deepEqual(f.state.requests, []);
});

test('switching account aborts the request and discards a late successful response', { timeout: 2000 }, async t => {
  const f = fixture(t);
  await f.render();
  await waitForLoad(f);
  let complete;
  const started = Promise.withResolvers();
  f.state.respond = () => {
    started.resolve();
    return new Promise(resolve => { complete = resolve; });
  };
  let pending;
  await act(async () => {
    f.current.grantConsent();
    pending = f.current.generate();
    await started.promise;
  });
  f.state.user = 'owner-b';
  await f.render({ meta: { ...meta, profileId: 'owner-b' }, transcript: null, loaded: false });
  assert.equal(f.state.requests[0].init.signal.aborted, true);
  await act(async () => {
    complete(success());
    assert.equal(await pending, false);
  });
  assert.deepEqual(f.state.writes, []);
  assert.equal(f.current.error, null);
  assert.equal(f.current.record, null);
});
