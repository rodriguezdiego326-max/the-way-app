#!/usr/bin/env node
// Manual-only cleanup of an interrupted, ordinary, pre-MFA baseline. This does
// not run qualification, change metadata, reset credentials, or delete users.
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { PROJECT_REF, ORIGIN, validateConfig, tokenClaims, guardedFetch } from './verify-subscription-staging-auth.mjs';

const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const require = createRequire(import.meta.url);
const LOGIN = ORIGIN + '/auth/v1/token?grant_type=password';
const USER = ORIGIN + '/auth/v1/user';
const LOGOUT = ORIGIN + '/auth/v1/logout?scope=global';
export const RESET_EVIDENCE = 'solapath-staging-auth-session-reset-evidence';

function ensure(condition) {
  if (!condition) throw new Error('session_reset_blocked');
}

export async function runSessionReset({
  env = process.env, fetchImpl = fetch, now = () => new Date(),
  currentCommit = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
} = {}) {
  // Do not forward the protected input to git or materialize credentials on disk.
  const serialized = env.SOLAPATH_STAGING_AUTH_CONFIG_JSON;
  delete env.SOLAPATH_STAGING_AUTH_CONFIG_JSON;
  const summary = {
    schemaVersion: 1, projectRef: PROJECT_REF, scope: 'interrupted_ordinary_pre_mfa_sessions_only',
    status: 'blocked', startedAtUtc: now().toISOString(), code: 'manual_reset_precondition_failed',
    passwordSignInAttempted: false, identityVerified: false, interruptedFixtureMatched: false,
    noFactorsVerified: false, ordinaryRoleVerified: false, emptySelfReviewVerified: false,
    globalSignoutAttempted: false, globalSignoutHttpStatus: null, globalSignoutAccepted: false,
    requiresIndependentSessionInventory: true, sessionRemovalVerified: false,
    credentialsWrittenToDisk: false, requiresDashboardUserCleanup: true, dashboardUserDeletionVerified: false,
    qualificationPhasesRun: false, fullStageAQualified: false, appleLifecycleQualified: false,
    fullAppDeletionQualified: false,
  };
  let folder;
  try {
    ensure(env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
      env.GITHUB_REPOSITORY === 'rodriguezdiego326-max/the-way-app' &&
      env.GITHUB_REF === 'refs/heads/codex/ios-subscription-release-integration' &&
      env.SOLAPATH_RESET_STAGING_AUTH_SESSIONS === 'true' && env.SOLAPATH_RUN_STAGING_AUTH === 'false' &&
      /^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? '') && env.GITHUB_SHA === env.SOLAPATH_AUTH_WORKFLOW_SHA &&
      env.GITHUB_SHA === currentCommit() && /^[0-9]+$/.test(env.GITHUB_RUN_ID ?? '') &&
      /^[0-9]+$/.test(env.GITHUB_RUN_ATTEMPT ?? '') &&
      require('@supabase/supabase-js/package.json').version === '2.57.4');
    ensure(typeof env.RUNNER_TEMP === 'string' && isAbsolute(env.RUNNER_TEMP));
    const temp = realpathSync(env.RUNNER_TEMP);
    ensure(temp !== ROOT && !temp.startsWith(ROOT + sep) && !ROOT.startsWith(temp + sep));
    const destination = join(temp, RESET_EVIDENCE);
    mkdirSync(destination, { mode: 0o700 }); // Refuse stale files and symlinks.
    folder = destination;
    Object.assign(summary, { sourceCommit: env.GITHUB_SHA, workflowCommit: env.SOLAPATH_AUTH_WORKFLOW_SHA,
      runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT });
    summary.code = 'ordinary_staging_configuration_required';
    ensure(typeof serialized === 'string' && serialized.length > 0 && serialized.length <= 32768);
    const config = validateConfig(JSON.parse(serialized), now().getTime());
    ensure(Object.keys(config.accounts).length === 1 && config.accounts.ordinary);
    const account = config.accounts.ordinary;
    summary.preflightObservedAtUtc = new Date(config.preflight.checkedAt).toISOString();
    const bounded = guardedFetch(fetchImpl);
    let token;
    let expected = LOGIN;
    // The pinned SDK logs thrown transport exceptions. Catch them inside the
    // boundary and never let arbitrary response/error text reach its logger.
    const sdkFetch = async (input, init = {}) => {
      try {
        ensure(typeof input === 'string' && input === expected && expected !== null);
        expected = null; // One request per explicit SDK operation; no retries.
        const headers = new Headers(init.headers);
        ensure(headers.get('apikey') === config.publishableKey);
        if (input === LOGIN) {
          const body = JSON.parse(init.body);
          ensure(init.method === 'POST' && body.email === account.email && body.password === account.password);
          return await bounded(input, init);
        }
        ensure(token && headers.get('authorization') === 'Bearer ' + token && init.body === undefined);
        if (input === USER && init.method === 'GET') return await bounded(input, init);
        ensure(input === LOGOUT && init.method === 'POST' && summary.identityVerified &&
          summary.interruptedFixtureMatched && summary.noFactorsVerified &&
          summary.ordinaryRoleVerified && summary.emptySelfReviewVerified);
        summary.globalSignoutAttempted = true;
        // The qualification harness is deliberately local-logout-only. This
        // separate transport allows precisely the verified user's global POST.
        const response = await fetchImpl(new URL(LOGOUT), {
          method: 'POST', headers, redirect: 'manual', signal: AbortSignal.timeout(15000),
        });
        summary.globalSignoutHttpStatus = response.status;
        await response.body?.cancel();
        // Never pass arbitrary response text through the SDK.
        if (response.ok) return new Response(null, { status: 204 });
      } catch { /* Only the fixed failure below leaves this boundary. */ }
      return Response.json({ message: 'session reset transport denied' }, { status: 400 });
    };
    const client = createClient(ORIGIN, config.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, debug: false },
      global: { fetch: sdkFetch },
    });
    summary.code = 'ordinary_signin_failed';
    summary.passwordSignInAttempted = true;
    const login = await client.auth.signInWithPassword(account);
    ensure(!login.error && login.data?.session);
    token = login.data.session.access_token;
    summary.code = 'ordinary_identity_unverified';
    const claims = tokenClaims(token, now().getTime());
    ensure(claims.aal === 'aal1' && login.data.user?.id === claims.sub && login.data.user.email === account.email);
    expected = USER;
    const verified = await client.auth.getUser(token);
    const user = verified.data?.user;
    ensure(!verified.error && user?.id === claims.sub && user.email === account.email);
    summary.identityVerified = true;
    // A fingerprint of the failed baseline, never a source of authority.
    summary.code = 'interrupted_baseline_marker_required';
    ensure(user.user_metadata?.role === 'APP_OWNER' && user.user_metadata.plan === 'family' &&
      user.user_metadata.adult_eligible === true);
    summary.interruptedFixtureMatched = true;
    summary.code = 'factor_free_account_required';
    ensure(user.factors === undefined || (Array.isArray(user.factors) && user.factors.length === 0));
    expected = USER;
    const factors = await client.auth.mfa.listFactors();
    ensure(!factors.error && Array.isArray(factors.data?.all) && factors.data.all.length === 0);
    summary.noFactorsVerified = true;
    const checkNull = async (name) => {
      const response = await bounded(ORIGIN + '/rest/v1/rpc/' + name, {
        method: 'POST', headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}',
      });
      ensure(response.status === 200 && await response.json() === null);
    };
    summary.code = 'ordinary_role_required';
    await checkNull('get_app_admin_role');
    summary.ordinaryRoleVerified = true;
    summary.code = 'empty_self_review_required';
    await checkNull('get_my_family_adult_review');
    summary.emptySelfReviewVerified = true;
    summary.code = 'global_signout_not_confirmed';
    tokenClaims(token, now().getTime());
    expected = LOGOUT;
    const result = await client.auth.signOut({ scope: 'global' });
    // auth-js may suppress 401, 403 or 404. Require an actual successful POST.
    ensure(!result.error && summary.globalSignoutAttempted && summary.globalSignoutHttpStatus >= 200 &&
      summary.globalSignoutHttpStatus < 300);
    summary.globalSignoutAccepted = true;
    summary.status = 'accepted_pending_independent_inventory';
    summary.code = 'global_signout_accepted';
  } catch {
    // The current fixed step label is the only failure detail retained.
    summary.status = 'blocked';
  } finally {
    summary.finishedAtUtc = now().toISOString();
    if (folder) {
      const write = (name, value) => writeFileSync(join(folder, name), JSON.stringify(value, null, 2) + '\n',
        { mode: 0o600, flag: 'wx' });
      write('run-summary.json', summary);
      write('cleanup.json', { checkedAtUtc: summary.finishedAtUtc, credentialsWrittenToDisk: false,
        privateStateFilesCreated: false, requiresIndependentSessionInventory: true,
        sessionRemovalVerified: false, requiresDashboardUserCleanup: true, dashboardUserDeletionVerified: false });
    }
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    ensure(process.argv.length === 2);
    process.umask(0o077);
    const result = await runSessionReset();
    console.log(JSON.stringify({ status: result.status, code: result.code, requiresIndependentSessionInventory: true }));
    if (!result.globalSignoutAccepted) process.exitCode = 1;
  } catch {
    console.error('Staging session cleanup blocked; independent inventory required.');
    process.exitCode = 1;
  }
}
