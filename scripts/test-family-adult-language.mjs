import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

const read = (p) => fs.readFileSync(p, 'utf8');
const engine = read('src/lib/familyAccountEngine.ts');
const panel = read('src/components/family/FamilyAdultsPanel.tsx');
const i18n = read('src/lib/i18n.tsx');
const dictionary = i18n.slice(0, i18n.indexOf('interface LanguageContextValue'));
// Restrict evaluation to ordinary quoted literals, never execute i18n's UI.
const quoted = String.raw`(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')`;
const entries = [...dictionary.matchAll(new RegExp(String.raw`^\s*(${quoted})\s*:\s*(${quoted})\s*,\s*$`, 'gm'))];
const spanish = new Map(entries.map(([, key, val]) => [
  vm.runInNewContext(key), vm.runInNewContext(val),
]));
// Run the actual engine with no network client. Any RPC would fail.
const isolated = engine.replace("import { supabase } from '@/lib/supabase';",
  'const supabase = new Proxy({}, { get() { throw new Error("network prohibited"); } });');
assert.notEqual(isolated, engine);
const { FAMILY_ERROR_COPY, familyErrorMessage } = await import(
  'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(isolated)).toString('base64')
);

const t = (language, message) => language === 'es' ? spanish.get(message) ?? message : message;
for (const [code, message] of Object.entries(FAMILY_ERROR_COPY)) {
  test(`Family public error ${code} has English and Spanish copy`, () => {
    assert.equal(familyErrorMessage(new Error('  ' + code + ' ')), message);
    assert.equal(t('en', message), message);
    assert.ok(spanish.has(message), message);
    assert.notEqual(t('es', message), message);
  });
}
for (const value of [new Error('unknown'), new Error('constructor'), new Error('__proto__'), new Error('toString'), new Error('synthetic private SQL detail'), null, {}]) {
  test(`Family unmapped error ${String(value)} is safe and localized`, () => {
    const message = familyErrorMessage(value);
    assert.equal(message, 'Something went wrong. Please try again.');
    assert.equal(t('es', message), 'Ocurrió un error. Inténtalo de nuevo.');
  });
}
test('Family panel translates both action errors explicitly and localizes loads', () => {
  assert.equal(panel.split('setActionError(t(familyErrorMessage(e)));').length - 1, 2);
  for (const label of ['Adults With Access', 'Invite Adult', "We couldn't load Adults With Access. Please try again.", 'Retry', 'Working...']) {
    assert.ok(spanish.has(label), label);
    assert.notEqual(t('es', label), label);
  }
});
test('Family panel retains guarded owner and adult actions and bilingual confirmation copy', () => {
  assert.ok(panel.includes('isOwner && !isSelf && adult.family_role !== \'OWNER\''));
  assert.ok(panel.includes('!loading && !loadFailed && self && !isOwner'));
  assert.ok(panel.includes('!loading && !loadFailed && isOwner'));
  for (const pair of [
    "localize('Leave', 'Salir')", "localize('Remove', 'Quitar')",
    "localize('Leave Family', 'Salir de Familia')", "localize('Cancel', 'Cancelar')",
    "localize('Leave this Family?', '¿Salir de esta Familia?')",
    "localize('Remove this adult from your Family?', '¿Quitar a este adulto de tu Familia?')",
    'Tus datos personales permanecen contigo.',
  ]) assert.ok(panel.includes(pair), pair);
});
