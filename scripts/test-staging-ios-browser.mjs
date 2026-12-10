// Exercise the actual staging build, including its request guard and storage adapter.
// No Apple account, native Keychain, live Supabase project or CI secrets are used.
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join, resolve, sep} from 'node:path';
import {buildWeb, inspectWeb, origin} from './build-staging-ios.mjs';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const key = 'sb_publishable_' + 'fixture'.repeat(5);
const app = 'https://staging-client.invalid';
const suffix = 'sb-' + new URL(origin).hostname.split('.')[0] + '-auth-token';
const staging = 'solapath_staging_recovery_auth_' + suffix;
const ordinary = 'solapath_auth_' + suffix;
const password = 'offline-test-input';

async function check(browser, root, language) {
  const es = language === 'es';
  const user = {
    id: '75000000-0000-4000-8000-00000000000' + (es ? '2' : '1'),
    email: 'fixture-' + language + '@example.invalid', aud: 'authenticated', role: 'authenticated',
    app_metadata: {solapath_fixture: 'deletion-v1'}, user_metadata: {},
  };
  const token = 'offline-' + language;
  const ownDraft = 'theway_draft_' + user.id + '_note';
  const otherDraft = 'theway_draft_75000000-0000-4000-8000-000000000003_note';
  const context = await browser.newContext({
    viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true,
    serviceWorkers: 'block',
    storageState: {cookies: [], origins: [{origin: app, localStorage:
      [ordinary, ownDraft, otherDraft].map(name => ({name, value: 'sentinel'}))}]},
  });
  const events = [];
  const errors = [];
  // A blocked socket constructor must not unmount the app. Simulate a
  // synchronous denial on every fresh document, including session recovery.
  await context.addInitScript(() => {
    Object.defineProperty(window, 'WebSocket', {value: class extends WebSocket {
      constructor() {
        throw new DOMException('Realtime unavailable in staging', 'SecurityError');
      }
    }});
  });
  let stallNextProfile = false;
  const attempts = () => events.filter(event => event === 'delete').length;
  // Intercept below the SDK and compiled fetch guard. Every browser request
  // terminates locally, even if an unexpected host or route is introduced.
  async function service(route, request, url) {
    const json = (body, status = 200) => route.fulfill({status, json: body,
      headers: {'access-control-allow-origin': app}});
    const path = request.method() + ' ' + url.pathname;
    const headers = await request.allHeaders();
    assert.equal(headers.apikey, key);
    if (path === 'POST /auth/v1/token') {
      assert.equal(url.search, '?grant_type=password');
      const body = request.postDataJSON();
      assert.equal(body.password, password);
      const unmarked = body.email === 'unmarked@example.invalid';
      assert.ok(unmarked || body.email === user.email);
      events.push(unmarked ? 'unmarked' : 'login');
      return json({access_token: token, refresh_token: 'offline-refresh', expires_in: 3600,
        token_type: 'bearer', user: unmarked ? {...user, email: body.email, app_metadata: {}} : user});
    }
    assert.equal(headers.authorization, 'Bearer ' + token);
    if (path === 'GET /rest/v1/profiles') {
      assert.equal(url.searchParams.get('id'), 'eq.' + user.id);
      if (stallNextProfile) {
        stallNextProfile = false;
        events.push('stalled profile');
        // Leave this one request pending so the app must abort it and offer retry.
        return;
      }
      events.push(attempts() ? 'missing profile' : 'profile');
      return json(attempts() ? [] : [{id: user.id, app_language: language, onboarding_completed: false}]);
    }
    if (path === 'GET /auth/v1/user') {
      events.push('verify');
      return json(user);
    }
    if (path === 'POST /functions/v1/delete-account') {
      assert.deepEqual(Object.keys(request.postDataJSON()), ['appVersion']);
      events.push('delete');
      return attempts() === 1 ? json({error: 'deletion_failed', step: 'auth'}, 500) : json({ok: true});
    }
    if (path === 'POST /auth/v1/logout') {
      assert.equal(url.search, '?scope=local');
      events.push('logout');
      // Auth has already removed this identity. The local session must still clear.
      return json({code: 403, message: 'user_not_found'}, 403);
    }
    assert.fail('Unexpected staging route ' + path);
  }

  let page;
  const button = name => page.getByRole('button', {name, exact: true});
  const signin = es ? 'Ya tengo una cuenta' : 'I Already Have an Account';
  const action = es ? 'Eliminar mi cuenta' : 'Delete My Account';
  const proceed = es ? 'Entiendo, continuar' : 'I Understand, Continue';
  const word = es ? 'ELIMINAR' : 'DELETE';
  async function launch() {
    page = await context.newPage();
    page.setDefaultTimeout(25000);
    page.on('pageerror', error => errors.push(error.message.slice(0, 130)));
    await page.goto(app);
  }
  async function storage(signedIn, deleted = false) {
    const [session, normal, own, other] = await page.evaluate(
      names => names.map(name => localStorage.getItem(name)), [staging, ordinary, ownDraft, otherDraft]);
    if (signedIn) assert.equal(JSON.parse(session)?.user.id, user.id);
    else assert.equal(session, null);
    assert.equal(normal, 'sentinel');
    assert.equal(own, deleted ? null : 'sentinel');
    assert.equal(other, 'sentinel');
  }
  async function confirmScreen() {
    await button(proceed).click();
    const field = page.locator('#account-deletion-confirmation');
    assert.equal(await field.inputValue(), '');
    assert.ok(await button(action).isDisabled());
    return field;
  }
  async function openDeletion() {
    await page.getByText(es ? 'Opciones de cuenta' : 'Account options', {exact: true}).click();
    await page.getByText(user.email, {exact: true}).waitFor();
    await button(action).click();
    return confirmScreen();
  }

  try {
    await context.route('**/*', async route => {
      try {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === origin) return await service(route, request, url);
        assert.equal(url.origin, app);
        assert.equal(request.method(), 'GET');
        const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
        assert.ok(path.startsWith(root + sep));
        if (!existsSync(path) && ['/favicon.ico', '/vite.svg'].includes(url.pathname)) {
          return await route.fulfill({status: 404, body: ''});
        }
        await route.fulfill({path});
      } catch (error) {
        errors.push(error.message.slice(0, 160));
        await route.abort();
      }
    });
    await launch();
    await button(es ? 'Español' : 'English').click();
    await button(signin).click();
    const email = page.getByLabel(es ? 'Correo electrónico' : 'Email', {exact: true});
    const submit = button(es ? 'Iniciar sesión' : 'Sign In');
    await email.fill('unmarked@example.invalid');
    await page.getByLabel(es ? 'Contraseña' : 'Password', {exact: true}).fill(password);
    await submit.click();
    await page.getByRole('alert').waitFor();
    assert.deepEqual(events, ['unmarked']);
    await storage(false);
    await email.fill(user.email);
    await submit.click();
    await page.getByText(es ? 'Opciones de cuenta' : 'Account options', {exact: true}).waitFor();
    await storage(true);
    assert.deepEqual(events, ['unmarked', 'login', 'profile']);
    // A device upgrading from 284 can already have a persisted session.
    // Exercise that path before any deletion, including explicit retry.
    await page.close();
    stallNextProfile = true;
    await launch();
    await page.getByRole('heading', {name: es ? 'No se pudo cargar tu perfil' : 'Could not load your profile',
      exact: true}).waitFor({timeout: 40000});
    assert.deepEqual(events, ['unmarked', 'login', 'profile', 'stalled profile']);
    await button(es ? 'Reintentar' : 'Try again').click();
    const first = await openDeletion();
    await storage(true);
    await first.fill(es ? 'DELETE' : 'ELIMINAR');
    assert.ok(await button(action).isDisabled());
    await button(es ? 'Cancelar' : 'Cancel').click();
    const second = await confirmScreen();
    assert.equal(attempts(), 0);
    await second.fill(word);
    await button(action).click();
    await page.getByRole('alert').filter({hasText: es ? 'Se eliminó tu perfil' : 'Your profile was removed'}).waitFor();
    assert.equal(await second.inputValue(), '');
    assert.ok(await button(action).isDisabled());
    assert.equal(attempts(), 1);
    await storage(true);

    // Start with a new document and no sessionStorage. Only the adapter's
    // persisted sign-in can bring the user back to the missing-profile screen.
    await page.close();
    await launch();
    const retry = await openDeletion();
    await storage(true);
    assert.equal(attempts(), 1);
    await retry.fill(word);
    await Promise.all([page.waitForEvent('domcontentloaded'), button(action).click()]);
    await button(signin).waitFor();
    await storage(false, true);
    assert.deepEqual(events, ['unmarked', 'login', 'profile', 'stalled profile', 'profile', 'verify', 'delete',
      'missing profile', 'verify', 'delete', 'logout']);
    assert.deepEqual(errors, []);
    console.log(language, 'blocked sockets, sign-in, session restore, profile timeout and retry, fixture rejection, cancellation, relaunch, deletion retry and isolation passed');
  } catch (error) {
    console.error({language, events, errors});
    throw error;
  } finally {
    await context.close();
  }
}

const root = mkdtempSync(join(tmpdir(), 'solapath-staging-ios-'));
try {
  await buildWeb(key, root);
  console.log('Offline staging browser payload SHA-256', inspectWeb(root, key));
  // Disable host resolution as a second layer behind the terminating routes.
  // Playwright's offline mode would also switch the UI to the public Bible reader.
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_BIN, headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND']});
  try {
    await Promise.all(['en', 'es'].map(language => check(browser, root, language)));
  } finally { await browser.close(); }
} finally { rmSync(root, {recursive: true, force: true}); }
