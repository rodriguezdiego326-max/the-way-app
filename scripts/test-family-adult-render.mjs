import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';

// Render the real TSX and Family engine against a closed, synthetic client.
// No Supabase initialization, actual account, provider, or native bridge.
const require = createRequire(import.meta.url);
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://fixture.invalid' });
for (const key of ['window', 'document', 'navigator', 'localStorage', 'MutationObserver', 'Node', 'NodeFilter', 'HTMLElement', 'Event', 'MouseEvent']) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true, writable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw Error('network forbidden in Family render qualification'); };
const { createRoot } = require('react-dom/client');
after(() => { globalThis.fetch = originalFetch; dom.window.close(); });

const owner = { profile_id: 'fixture-owner', display_name: 'Synthetic owner', family_role: 'OWNER', joined_at: '2026-01-01T12:00:00Z' };
const adult = { profile_id: 'fixture-adult', display_name: 'Synthetic adult', family_role: 'ADULT', joined_at: '2026-01-01T12:00:00Z' };
const family = 'fixture-family';
const h = React.createElement;
const read = (path) => readFileSync(path, 'utf8');
const mockModules = new Map();
const cache = new Map();
const paths = new Map([
  ['@/lib/familyAccountEngine', 'src/lib/familyAccountEngine.ts'],
  ['@/lib/i18n', 'src/lib/i18n.tsx'],
  ['@/components/circle/CircleConfirmDialog', 'src/components/circle/CircleConfirmDialog.tsx'],
]);
function exactModule(path) {
  if (cache.has(path)) return cache.get(path).exports;
  const result = ts.transpileModule(read(path), { fileName: path, compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
  }, reportDiagnostics: true });
  assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0, path);
  const module = { exports: {} };
  cache.set(path, module);
  const isolatedRequire = (name) => {
    if (mockModules.has(name)) return mockModules.get(name);
    if (paths.has(name)) return exactModule(paths.get(name));
    if (['react', 'react/jsx-runtime', 'lucide-react'].includes(name)) return require(name);
    throw Error('unexpected module in closed Family render test: ' + name);
  };
  new Function('require', 'module', 'exports', result.outputText)(isolatedRequire, module, module.exports);
  return module.exports;
}

let fixture;
const supabase = {
  auth: { getUser: async () => ({ data: { user: { id: fixture.account } }, error: null }) },
  rpc: async (name, args) => {
    fixture.calls.push({ name, args });
    assert.equal(args.p_family_profile_id, family);
    if (name === 'get_family_account_summaries') {
      if (fixture.failLoad) return { data: null, error: { message: 'synthetic load failure' } };
      return { data: [owner, adult], error: null };
    }
    if (name === 'leave_family' || name === 'remove_family_adult') {
      assert.equal(name, fixture.account === owner.profile_id ? 'remove_family_adult' : 'leave_family');
      if (name === 'remove_family_adult') assert.equal(args.p_target_profile_id, adult.profile_id);
      if (fixture.deferred) return fixture.deferred.promise;
      return { data: null, error: fixture.failure ? { message: fixture.failure } : null };
    }
    throw Error('unexpected RPC ' + name);
  },
};
mockModules.set('@/lib/supabase', { supabase });
mockModules.set('@/lib/utils', { vibrate() {} });
mockModules.set('@/components/family/FamilyPendingInvitations', { __esModule: true, default: () => h('div', { 'data-qualifier': 'owner-pending' }) });
mockModules.set('@/components/family/FamilySubscriptionSeats', { __esModule: true, default: () => h('div', { 'data-qualifier': 'seats-not-tested' }) });
const { LanguageProvider } = exactModule('src/lib/i18n.tsx');
const Panel = exactModule('src/components/family/FamilyAdultsPanel.tsx').default;

async function mount(t, language, account, failLoad = false) {
  fixture = { account, calls: [], invited: 0, left: 0, failLoad, failure: null, deferred: null };
  localStorage.clear(); localStorage.setItem('solapath_ui_language', language);
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = createRoot(el);
  t.after(async () => { await act(async () => root.unmount()); el.remove(); });
  await act(async () => root.render(h(LanguageProvider, null, h(Panel, {
    familyProfileId: family, familyName: 'Synthetic family',
    onInviteAdult: () => fixture.invited++, onLeft: () => fixture.left++,
  }))));
  const find = (label, target = el) => [...target.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label);
  const tap = async (label, target = el) => {
    const button = find(label, target); assert.ok(button, `button ${label}`);
    await act(async () => button.click());
  };
  return { el, find, tap, dialog: () => el.querySelector('[role="alertdialog"]'), mutations: () => fixture.calls.filter(c => c.name !== 'get_family_account_summaries') };
}

test('Spanish adult leave: role separation, cancel, failure, busy suppression, successful retry', async t => {
  const ui = await mount(t, 'es', adult.profile_id);
  assert.match(ui.el.textContent, /Tus datos personales permanecen contigo/);
  assert.ok(ui.find('Salir'));
  assert.equal(ui.find('Invitar adulto'), undefined);
  assert.equal(ui.el.querySelector('[aria-label^="Quitar a"]'), null);
  assert.equal(ui.el.querySelector('[data-qualifier="owner-pending"]'), null);
  await ui.tap('Salir'); assert.match(ui.dialog().textContent, /¿Salir de esta Familia\?/);
  await ui.tap('Cancelar', ui.dialog()); assert.equal(ui.dialog(), null); assert.equal(ui.mutations().length, 0);
  await ui.tap('Salir'); fixture.failure = 'not_a_member';
  await ui.tap('Salir de Familia', ui.dialog());
  assert.equal(ui.dialog().querySelector('[role="alert"]').textContent, 'Ya no eres miembro de esta Familia.');
  assert.equal(fixture.left, 0);
  fixture.failure = null;
  let settle; const promise = new Promise(resolve => { settle = resolve; }); fixture.deferred = { promise };
  await ui.tap('Salir de Familia', ui.dialog());
  assert.ok(ui.find('Procesando...', ui.dialog()).disabled);
  assert.ok(ui.find('Cancelar', ui.dialog()).disabled);
  const before = ui.mutations().length;
  await act(async () => ui.dialog().parentElement.click());
  assert.ok(ui.dialog(), 'a pending mutation cannot be dismissed through the backdrop');
  assert.equal(ui.mutations().length, before);
  await act(async () => settle({ data: null, error: null }));
  assert.equal(ui.dialog(), null); assert.equal(fixture.left, 1); assert.equal(ui.mutations().length, 2);
});

test('Spanish owner remove: owner controls, denial, retry, only selected adult removed', async t => {
  const ui = await mount(t, 'es', owner.profile_id);
  assert.match(ui.el.textContent, /Los propietarios de Familia aún no pueden salir/);
  assert.equal(ui.find('Salir'), undefined);
  assert.ok(ui.el.querySelector('[data-qualifier="owner-pending"]'));
  await ui.tap('Invitar adulto'); assert.equal(fixture.invited, 1);
  assert.equal(ui.el.querySelectorAll('[aria-label^="Quitar a"]').length, 1);
  await ui.tap('Quitar a Synthetic adult de Familia');
  assert.match(ui.dialog().textContent, /¿Quitar a este adulto de tu Familia\?/);
  fixture.failure = 'not_family_owner'; await ui.tap('Quitar', ui.dialog());
  assert.equal(ui.dialog().querySelector('[role="alert"]').textContent, 'Solo el propietario de la Familia puede realizar esta acción.');
  assert.match(ui.el.textContent, /Synthetic adult/);
  fixture.failure = null; await ui.tap('Quitar', ui.dialog());
  assert.equal(ui.dialog(), null); assert.doesNotMatch(ui.el.textContent, /Synthetic adult/);
  assert.match(ui.el.textContent, /Synthetic owner/);
  assert.equal(fixture.left, 0); assert.equal(ui.mutations().length, 2);
});

test('English adult load failure/retry and unknown error disclosure', async t => {
  const ui = await mount(t, 'en', adult.profile_id, true);
  assert.match(ui.el.textContent, /We couldn't load Adults With Access/);
  assert.equal(ui.find('Invite Adult'), undefined); assert.equal(ui.find('Leave'), undefined);
  fixture.failLoad = false; await ui.tap('Retry');
  assert.match(ui.el.textContent, /Your personal data stays with you/);
  await ui.tap('Leave'); assert.match(ui.dialog().textContent, /Leave this Family\?/);
  fixture.failure = 'synthetic private query detail'; await ui.tap('Leave Family', ui.dialog());
  assert.equal(ui.dialog().querySelector('[role="alert"]').textContent, 'Something went wrong. Please try again.');
  assert.doesNotMatch(ui.el.textContent, /synthetic private query detail/);
  await ui.tap('Cancel', ui.dialog()); assert.equal(ui.dialog(), null); assert.equal(fixture.left, 0);
});
