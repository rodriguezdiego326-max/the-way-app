import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { STAGING_PUBLISHABLE_KEY } from '../../../../scripts/run-staging-expired-token-ci.mjs';
import { ACTORS } from './exercise.mjs';
import { ACTOR, ENDPOINT, FIXTURES, ORIGIN, TITLE } from './staging-insights-bundle.mjs';

const base = `${ORIGIN}/functions/v1/${ENDPOINT}`;
const responseErrors = new Set([
  'unauthorized', 'fixture_owner_required', 'generated_fixture_required', 'staging_slot_closed',
  'not_configured', 'wrong_project', 'staging_gate_unavailable', 'staging_budget_guard', 'staging_provider_unconfigured',
  'provider_unavailable', 'provider_error', 'invalid_request', 'request_too_large', 'server_error',
]);
const report = { results: [], checks: {}, signedOut: false, passed: false };
const clients = [];
const dispatched = new Set();

function validContext(env) {
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_REPOSITORY, 'rodriguezdiego326-max/the-way-app');
  assert.equal(env.GITHUB_REF, 'refs/heads/codex/ios-insights-replacement');
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(env.GITHUB_SHA, env.GITHUB_WORKFLOW_SHA);
  assert.equal(ACTOR, ACTORS.A);
}

async function openSession(actor, password) {
  assert.ok(password?.length >= 20);
  const client = createClient(ORIGIN, STAGING_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (uri, options) => {
        const u = new URL(uri);
        assert.equal(u.origin, ORIGIN);
        assert.match(u.pathname, /^\/auth\/v1\/(token|logout)$/);
        return fetch(uri, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
      },
    },
  });
  const email = `solapath-qualification-v2-a17-${actor.toLowerCase()}@example.invalid`;
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session?.access_token) throw new Error('fixture_sign_in_failed');
  clients.push(client);
  assert.equal(data.user?.id, ACTORS[actor]);
  return data.session.access_token;
}

function sample(language) {
  return { transcript: FIXTURES[language], title: TITLE, responseLanguage: language };
}

async function invoke(token, payload) {
  const headers = { apikey: STAGING_PUBLISHABLE_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(base, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(105000),
  });
  return { status: response.status, cached: response.headers.get('cache-control') !== 'no-store',
    payload: await response.json().catch(() => null) };
}

async function verify(language, token) {
  assert.ok(Object.hasOwn(FIXTURES, language) && !dispatched.has(language));
  dispatched.add(language);
  const result = { language };
  report.results.push(result);
  const response = await invoke(token, sample(language));
  result.status = response.status;
  if (response.status !== 200) {
    const error = response.payload?.error;
    result.error = responseErrors.has(error) ? error : 'unclassified_response';
    throw new Error('fixture_provider_check_failed');
  }
  const insights = response.payload?.insights;
  assert.ok(insights?.summary?.trim().length > 0);
  assert.ok(Array.isArray(insights.reflectionQuestions) && insights.reflectionQuestions.length >= 3);
  assert.ok(insights.modelVersion === 'gpt-6-luna' || /^gpt-6-luna-\d{4}-\d{2}-\d{2}$/.test(insights.modelVersion));
  assert.equal(response.cached, false);
  result.structuredOutput = true;
  const prose = [insights.summary, ...insights.reflectionQuestions].join(' ').normalize('NFC').toLowerCase();
  const words = new Set(prose.match(/\p{L}+/gu));
  const markers = language === 'Spanish'
    ? ['que', 'una', 'los', 'las', 'del', 'para', 'por', 'cómo', 'qué', 'puedes']
    : ['the', 'and', 'you', 'your', 'with', 'can', 'how', 'what', 'this', 'that'];
  result.expectedLanguageMarkers = markers.filter(word => words.has(word)).length >= 4;
  assert.equal(result.expectedLanguageMarkers, true);
  result.model = 'gpt-6-luna';
}

let stage = 'context';
try {
  validContext(process.env);
  const { SOLAPATH_STAGING_A17_PASSWORD_A: owner, SOLAPATH_STAGING_A17_PASSWORD_B: peer } = process.env;
  delete process.env.SOLAPATH_STAGING_A17_PASSWORD_A;
  delete process.env.SOLAPATH_STAGING_A17_PASSWORD_B;
  stage = 'anonymous';
  assert.equal((await invoke(null, sample('English'))).status, 401);
  report.checks.anonymousDenied = true;
  stage = 'auth';
  const ownerToken = await openSession('A', owner);
  const peerToken = await openSession('B', peer);
  stage = 'ownership';
  assert.equal((await invoke(peerToken, sample('English'))).status, 403);
  report.checks.peerDenied = true;
  stage = 'generated_input_only';
  assert.equal((await invoke(ownerToken, { ...sample('English'), title: 'Different fixture' })).status, 400);
  report.checks.otherFixtureDenied = true;
  for (const language of ['English', 'Spanish']) {
    try {
      await verify(language, ownerToken);
    } catch {
      report.results.at(-1).failed = true;
    }
  }
  report.passed = report.results.length === 2 && report.results.every(result => !result.failed);
} catch {
  report.failedAt = stage;
} finally {
  const closed = await Promise.allSettled(clients.map(client => client.auth.signOut({ scope: 'local' })));
  report.signedOut = closed.length > 0 && closed.every(r => r.status === 'fulfilled' && !r.value.error);
  report.passed = report.passed && report.signedOut;
  console.log('SOLAPATH_INSIGHTS_REPLACEMENT_RESULT ' + JSON.stringify(report));
  if (!report.passed) process.exitCode = 1;
}
