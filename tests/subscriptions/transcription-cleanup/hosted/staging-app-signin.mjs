import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { checkKey, origin, restrictedFetch, SIGN_IN_BRANCH, SIGN_IN_FIXTURES } from '../../../../scripts/build-staging-ios.mjs';
import { STAGING_PUBLISHABLE_KEY } from '../../../../scripts/run-staging-expired-token-ci.mjs';

const report = { profiles: [], signedOut: false, passed: false };
const clients = [];
let step = 'context';
try {
  const env = process.env;
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_REPOSITORY, 'rodriguezdiego326-max/the-way-app');
  assert.equal(env.GITHUB_REF, `refs/heads/${SIGN_IN_BRANCH}`);
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(env.GITHUB_SHA, env.GITHUB_WORKFLOW_SHA);
  const passwords = [env.SOLAPATH_STAGING_A17_PASSWORD_A, env.SOLAPATH_STAGING_A17_PASSWORD_B];
  delete env.SOLAPATH_STAGING_A17_PASSWORD_A;
  delete env.SOLAPATH_STAGING_A17_PASSWORD_B;
  step = 'publishable_key_controls';
  await checkKey(STAGING_PUBLISHABLE_KEY, fetch);
  report.publishableKeyControls = true;
  const transport = restrictedFetch(origin, req =>
    fetch(req, { signal: AbortSignal.timeout(15000) }), SIGN_IN_FIXTURES);
  const fixtures = Object.entries(SIGN_IN_FIXTURES);
  for (const [index, [email, id]] of fixtures.entries()) {
    const language = index === 0 ? 'en' : 'es';
    step = `sign_in_${language}`;
    const password = passwords[index];
    assert.ok(typeof password === 'string' && password.length >= 20);
    const client = createClient(origin, STAGING_PUBLISHABLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: transport },
    });
    const login = await client.auth.signInWithPassword({ email, password });
    if (login.data.session) clients.push(client);
    assert.equal(login.error, null);
    assert.equal(login.data.session?.user.id, id);
    step = `restore_${language}`;
    const refreshed = await client.auth.refreshSession();
    assert.equal(refreshed.error, null);
    assert.equal(refreshed.data.session?.user.id, id);
    const verified = await client.auth.getUser();
    assert.equal(verified.error, null);
    assert.equal(verified.data.user?.id, id);
    step = `profile_${language}`;
    const profile = await client.from('profiles').select('*').eq('id', id).maybeSingle();
    assert.equal(profile.error, null);
    assert.equal(profile.data?.id, id);
    assert.equal(profile.data?.app_language, language);
    assert.equal(profile.data?.onboarding_completed, true);
    const peerId = fixtures[1 - index][1];
    const peer = await client.from('profiles').select('id').eq('id', peerId).maybeSingle();
    assert.equal(peer.error, null);
    assert.equal(peer.data, null);
    report.profiles.push({ language, signIn: true, refresh: true, selfProfile: true, peerHidden: true });
  }
  report.passed = true;
} catch {
  report.failedAt = step;
} finally {
  const signouts = await Promise.allSettled(clients.map(client => client.auth.signOut({ scope: 'local' })));
  report.signedOut = clients.length === 2 && signouts.every(value => value.status === 'fulfilled' && !value.value.error);
  report.passed = report.passed && report.signedOut;
  console.log('SOLAPATH_STAGING_SIGNIN ' + JSON.stringify(report));
  if (!report.passed) process.exitCode = 1;
}
