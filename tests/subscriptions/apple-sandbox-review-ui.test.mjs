// Exercise the actual review UI with offline Apple/service adapters; no purchase or network calls.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<div id="root"></div>', {url: 'https://offline.invalid'});
for (const key of ['window', 'document', 'HTMLElement', 'Node']) {
  Object.defineProperty(globalThis, key, {value: dom.window[key], configurable: true});
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const {createElement, act} = await import('react');
const {createRoot} = await import('react-dom/client');
const require = createRequire(import.meta.url);
const mocks = {
  '@/lib/i18n': "export const useLanguage=()=>({language:globalThis.__appleReviewFixture.language});",
  '@/lib/appleSubscriptions': `
    const state=()=>globalThis.__appleReviewFixture;
    export const appleDiagnostic=error=>error?.code ?? 'apple_diagnostic_unavailable';
    export const appleTrialStatus=()=>({offer:'seven_day',eligibility:'eligible',trialAvailable:true});
    export const internalAppleCheckoutAvailable=async()=>false;
    export const loadAppleProducts=async()=>state().products;
    export const verifyAppleTestEnvironment=()=>state().verifyEnvironment();
    export const restoreAppleSamples=async()=>{throw Error('Unexpected restore')};
    export const manageAppleSubscriptions=async()=>{throw Error('Unexpected management')};
    export const testApplePurchase=(...args)=>state().purchase(...args);
  `,
};
const bundle = await build({
  entryPoints: ['src/components/AppleSubscriptionTesting.tsx'],
  tsconfig: 'tsconfig.app.json', bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  plugins: [{name: 'offline-apple-review', setup(b) {
    b.onResolve({filter: /^react(?:\/|$)/}, a => ({path: pathToFileURL(require.resolve(a.path)).href, external: true}));
    b.onResolve({filter: /^@\//}, a => Object.hasOwn(mocks, a.path) ? {path: a.path, namespace: 'fixture'} : undefined);
    b.onLoad({filter: /.*/, namespace: 'fixture'}, a => ({contents: mocks[a.path]}));
  }}],
});
const {default: Screen} = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const host = document.getElementById('root');
const products = [
  ['family.monthly', '$9.99'], ['family.annual', '$89.99'], ['plus.monthly', '$5.99'], ['plus.annual', '$49.99'],
].map(([suffix, price]) => ({id: 'com.rfgforge.solapath.' + suffix, name: suffix, price, eligibleForIntro: true,
  introOfferPresent: true, introOfferIsFreeTrial: true, trialValue: 7, trialUnit: 'day', trialPeriodCount: 1}));

async function fixture(t, language = 'en') {
  const state = {language, products, calls: [], scrolls: [], async verifyEnvironment() {}, async purchase(...args) {
    this.calls.push(args); return {status: 'pending', samples: []};
  }};
  globalThis.__appleReviewFixture = state;
  dom.window.HTMLElement.prototype.scrollIntoView = function(options) {state.scrolls.push({element: this, options});};
  const root = createRoot(host);
  await act(async () => root.render(createElement(Screen)));
  t.after(async () => act(async () => root.unmount()));
  const button = (label, parent = host) => [...parent.querySelectorAll('button')].find(b => b.textContent.trim() === label);
  const click = async (label, parent = host) => {
    const target = button(label, parent); assert.ok(target && !target.disabled, 'Expected enabled button: ' + label);
    await act(async () => target.click());
  };
  const card = price => [...host.querySelectorAll('h3')].find(h => h.textContent.includes(price))?.parentElement;
  const group = () => host.querySelector('[role="group"]');
  await click(language === 'es' ? 'Cargar planes de Apple' : 'Load Apple plans');
  return {state, button, click, card, group};
}
after(() => {dom.window.close(); delete globalThis.__appleReviewFixture;});

for (const language of ['en', 'es']) test(language + ' review appears inside its selected plan and receives focus without checkout', async t => {
  const f = await fixture(t, language);
  await f.click(language === 'es' ? 'Verificar entorno de prueba de Apple' : 'Verify Apple test environment');
  const selectedCard = f.card('$5.99'); assert.ok(selectedCard);
  await f.click(language === 'es' ? 'Revisar compra estándar sandbox' : 'Review standard sandbox purchase', selectedCard);
  const confirmation = f.group(); assert.ok(confirmation);
  assert.ok(selectedCard.contains(confirmation), 'Confirmation must be adjacent to the selected plan, not after every plan');
  assert.equal(document.activeElement, confirmation, 'Keyboard and assistive-technology focus moves to review');
  assert.equal(f.state.scrolls.at(-1)?.element, confirmation);
  assert.match(confirmation.textContent, /Personal Plus.*\$5\.99/);
  assert.equal(f.state.calls.length, 0, 'Review selection cannot start Apple checkout');
});

test('locked review explains verification beside each plan and cannot select checkout', async t => {
  const f = await fixture(t);
  for (const product of products) {
    const plan = f.card(product.price);
    const review = f.button('Review standard sandbox purchase', plan);
    assert.equal(review.disabled, true);
    assert.match(plan.textContent, /Verify Apple sandbox to enable purchase review/);
    assert.equal(f.button('Verify Apple test environment', plan).disabled, false);
    await act(async () => review.click());
  }
  assert.equal(f.group(), null); assert.equal(f.state.calls.length, 0);
});

test('a verification refresh failure clears prior verification and review without starting checkout', async t => {
  const f = await fixture(t); await f.click('Verify Apple test environment');
  await f.click('Review standard sandbox purchase', f.card('$5.99'));
  assert.ok(f.group());
  const diagnostic = 'apple_sandbox_refresh_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:14';
  f.state.verifyEnvironment = async () => {throw Object.assign(Error('apple_operation_failed'), {code: diagnostic});};
  await f.click('Verify Apple test environment');
  assert.equal(f.group(), null);
  assert.match(host.textContent, /Test checkout is locked until Apple sandbox verification succeeds/);
  assert.ok(host.textContent.includes(diagnostic));
  for (const product of products) {
    const plan = f.card(product.price);
    assert.equal(f.button('Review standard sandbox purchase', plan).disabled, true);
    assert.equal(f.button('Review trial test', plan).disabled, true);
    assert.match(plan.textContent, /Verify Apple sandbox to enable purchase review/);
  }
  assert.equal(f.state.calls.length, 0);
});

test('changing the selected plan replaces its review and cancel never purchases', async t => {
  const f = await fixture(t); await f.click('Verify Apple test environment');
  await f.click('Review standard sandbox purchase', f.card('$9.99'));
  await f.click('Review standard sandbox purchase', f.card('$5.99'));
  assert.equal(host.querySelectorAll('[role="group"]').length, 1);
  assert.ok(f.card('$5.99').contains(f.group()));
  assert.equal(f.card('$9.99').querySelector('[role="group"]'), null);
  await f.click('Cancel', f.group());
  assert.equal(f.group(), null); assert.equal(f.state.calls.length, 0);
});

test('plan-level verification reports its progress and failure where it was started, then unlocks review on retry', async t => {
  const f = await fixture(t);
  const plan = f.card('$5.99');
  const otherPlan = f.card('$9.99');
  const pending = Promise.withResolvers();
  f.state.verifyEnvironment = () => pending.promise;
  await f.click('Verify Apple test environment', plan);
  assert.match(plan.querySelector('[role="status"]').textContent, /Verifying Apple sandbox/);
  assert.equal(f.button('Review standard sandbox purchase', plan).disabled, true);
  assert.equal(f.button('Verify Apple test environment', otherPlan).disabled, true);

  const diagnostic = 'apple_sandbox_refresh_system:StoreKit.StoreKitError:1:SKInternalErrorDomain:14';
  await act(async () => pending.reject(Object.assign(Error('apple_operation_failed'), { code: diagnostic })));
  assert.ok(plan.querySelector('[role="alert"]').textContent.includes(diagnostic));
  assert.equal(otherPlan.querySelector('[role="alert"]'), null);
  assert.equal(f.button('Review standard sandbox purchase', plan).disabled, true);

  f.state.verifyEnvironment = async () => {};
  await f.click('Verify Apple test environment', plan);
  assert.equal(plan.querySelector('[role="alert"]'), null);
  assert.match(plan.querySelector('[role="status"]').textContent, /Apple sandbox verified/);
  await f.click('Review standard sandbox purchase', plan);
  assert.ok(plan.contains(f.group()));
  assert.equal(f.state.calls.length, 0);
});

test('only explicit Continue calls checkout once for the reviewed product while busy', async t => {
  const f = await fixture(t); const pending = Promise.withResolvers();
  f.state.purchase = async (...args) => {f.state.calls.push(args); return pending.promise;};
  await f.click('Verify Apple test environment');
  await f.click('Review standard sandbox purchase', f.card('$5.99'));
  assert.equal(f.state.calls.length, 0);
  const proceed = f.button('Continue to Apple test checkout', f.group());
  await act(async () => {proceed.click(); proceed.click();});
  assert.deepEqual(f.state.calls, [['com.rfgforge.solapath.plus.monthly', 'standard']]);
  assert.equal(proceed.disabled, true);
  await act(async () => pending.resolve({status: 'pending', samples: []}));
  assert.equal(f.group(), null);
  assert.match(host.textContent, /Awaiting Apple approval/);
});
