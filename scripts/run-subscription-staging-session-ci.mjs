#!/usr/bin/env node
// Manual, staging-only session qualification. No AuthAdmin, SQL, server keys,
// fixture creation, billing changes, or private-state artifacts. Each command
// shares private files only within the same running GitHub Actions job.
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { constants, closeSync, fstatSync, fsyncSync, lstatSync, mkdirSync,
  openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { PROJECT_REF, ORIGIN, FUNCTION_SLUG, validateConfig, tokenClaims,
  readPrivateJson, writePrivateJson, runPhase, guardedFetch,
  checkResponse, resultFor } from './verify-subscription-staging-auth.mjs';
import { sanitizePhaseReport } from './run-subscription-staging-auth-ci.mjs';

export const PRIVATE_DIRECTORY = 'solapath-staging-session-private';
export const EVIDENCE_DIRECTORY = 'solapath-staging-session-evidence';
export const MAX_WAIT_MS = 10 * 60 * 1000;
export const POLL_MS = 10000;
export const PREPARATION_PHASES = ['baseline', 'signout', 'prepare-ban'];
const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const HARNESS = join(ROOT, 'scripts/verify-subscription-staging-auth.mjs');
const HARNESS_SHA256 = 'e1ae2542bf076319ee9a6a35d00419d0a3617f0d45ece9b8a0ef286f7016b28b';
const REPOSITORY = 'rodriguezdiego326-max/the-way-app';
const REF = 'refs/heads/codex/ios-subscription-release-integration';
const JOB = 'manual-staging-session-boundaries';
const ALIASES = ['a', 'b'];
const FILES = ['readiness.json', 'preparation.json', 'ban.json', 'cleanup.json'];
const PREPARE_CASES = ['real_password_session_aal1', 'before_dashboard_action_disabled_status'];
const BAN_CASES = ['banned_bearer_api_denied', 'banned_active_session_rpc_denied',
  'new_password_sign_in_denied'];
const CONFIG_CODES = new Set(['invalid_configuration', 'staging_target_mismatch',
  'publishable_key_required', 'invalid_preflight', 'fresh_no_outbound_preflight_required',
  'invalid_accounts', 'invalid_account', 'synthetic_email_required',
  'strong_synthetic_password_required', 'distinct_accounts_required']);
class SessionError extends Error {}
const ensure = (value, code = 'session_precondition_failed') => {
  if (!value) throw new SessionError(code);
};
const hash = (value) => createHash('sha256').update(value).digest('hex');
const exactKeys = (value, keys) => Boolean(value && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|'));
const within = (parent, path) => {
  const part = relative(parent, path);
  return part === '' || (!part.startsWith('..') && !isAbsolute(part));
};
const currentSource = () => execFileSync('git', ['rev-parse', 'HEAD'],
  { cwd: ROOT, encoding: 'utf8' }).trim();
const contextOf = (env) => ({ sourceCommit: env.GITHUB_SHA,
  workflowCommit: env.SOLAPATH_AUTH_WORKFLOW_SHA, runId: env.GITHUB_RUN_ID,
  runAttempt: env.GITHUB_RUN_ATTEMPT, job: env.GITHUB_JOB });
const limitations = () => ({ pairingVerifiedByWorkflow: false, fullA03Qualified: false,
  fullStageAQualified: false, appleLifecycleQualified: false,
  deployedHostDigestVerifiedByWorkflow: false, requiresDashboardUserCleanup: true,
  dashboardUserDeletionVerified: false });
const baseReport = (env, command, now) => ({ schemaVersion: 1, projectRef: PROJECT_REF,
  functionSlug: FUNCTION_SLUG, ...contextOf(env), command,
  checkedAtUtc: new Date(now()).toISOString(), ...limitations() });
const failureCode = (error) => error instanceof SessionError
  ? error.message : 'session_operation_failed';
// existsSync follows symlinks and reports a dangling link as absent. Every
// creation/cleanup boundary must instead account for the directory entry.
function entryExists(path) {
  try { lstatSync(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

function assertJobContext(env) {
  ensure(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === REF &&
    env.GITHUB_REPOSITORY === REPOSITORY && env.GITHUB_JOB === JOB &&
    env.SOLAPATH_RUN_STAGING_SESSION_BOUNDARIES === 'true' &&
    env.SOLAPATH_RUN_STAGING_AUTH === 'false' &&
    env.SOLAPATH_RESET_STAGING_AUTH_SESSIONS === 'false' &&
    /^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? '') &&
    /^[0-9a-f]{40}$/.test(env.SOLAPATH_AUTH_WORKFLOW_SHA ?? '') &&
    /^[0-9]+$/.test(env.GITHUB_RUN_ID ?? '') && /^[1-9][0-9]*$/.test(env.GITHUB_RUN_ATTEMPT ?? ''),
  'manual_session_context_required');
}
export function assertManualContext(env, source) {
  assertJobContext(env);
  ensure(env.GITHUB_SHA === source, 'manual_session_context_required');
  ensure(hash(readFileSync(HARNESS)) === HARNESS_SHA256, 'reviewed_harness_required');
}

export function validateSessionConfig(serialized, now = Date.now()) {
  ensure(typeof serialized === 'string' && serialized.length > 0 && serialized.length <= 32768,
    'session_configuration_required');
  let value;
  try { value = JSON.parse(serialized); } catch { throw new SessionError('invalid_configuration'); }
  ensure(exactKeys(value, ['projectRef', 'origin', 'functionSlug', 'publishableKey', 'preflight', 'accounts']) &&
    exactKeys(value.accounts, ALIASES), 'two_ordinary_accounts_required');
  ensure(value.accounts.a?.email !== value.accounts.b?.email, 'distinct_accounts_required');
  const configs = {};
  for (const alias of ALIASES) {
    const config = { ...value, accounts: { ordinary: value.accounts[alias] } };
    try { validateConfig(config, now); }
    catch (error) {
      throw new SessionError(CONFIG_CODES.has(error?.message) ? error.message : 'invalid_configuration');
    }
    configs[alias] = config;
  }
  return configs;
}

function ownedDirectory(path) {
  const stat = lstatSync(path);
  ensure(stat.isDirectory() && !stat.isSymbolicLink() && stat.uid === process.getuid() &&
    (stat.mode & 0o777) === 0o700 && realpathSync(path) === path, 'unsafe_session_directory');
}
function pathsFor(env) {
  ensure(typeof env.RUNNER_TEMP === 'string' && isAbsolute(env.RUNNER_TEMP), 'runner_temp_required');
  const temp = realpathSync(env.RUNNER_TEMP);
  ensure(temp === resolve(env.RUNNER_TEMP) && !within(ROOT, temp) && !within(temp, ROOT),
    'external_runner_temp_required');
  return { private: join(temp, PRIVATE_DIRECTORY), evidence: join(temp, EVIDENCE_DIRECTORY) };
}
function writeEvidence(paths, filename, data) {
  ensure(FILES.includes(filename), 'unexpected_evidence_file');
  ownedDirectory(paths.evidence);
  const target = join(paths.evidence, filename);
  if (entryExists(target)) {
    const existing = lstatSync(target);
    ensure(existing.isFile() && !existing.isSymbolicLink() && existing.nlink === 1 &&
      existing.uid === process.getuid() && (existing.mode & 0o777) === 0o600,
    'unsafe_evidence_file');
  }
  const temporary = join(paths.evidence, '.report-' + randomBytes(16).toString('hex'));
  let fd = openSync(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try {
    const stat = fstatSync(fd);
    ensure(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid() &&
      (stat.mode & 0o777) === 0o600, 'unsafe_evidence_file');
    writeFileSync(fd, JSON.stringify(data, null, 2) + '\n');
    fsyncSync(fd);
    closeSync(fd); fd = null;
    ownedDirectory(paths.evidence);
    renameSync(temporary, target);
  } finally {
    if (fd !== null) closeSync(fd);
    rmSync(temporary, { force: true });
  }
}
function statePath(paths, alias) { return join(paths.private, alias + '-state.json'); }
function configPath(paths, alias) { return join(paths.private, alias + '-config.json'); }

// Rebuild every printable result from a fixed vocabulary. The unchanged
// ordinary runner already validates baseline/signout reports. The two extra
// phases below have their own fixed status/layer/code contracts.
export function sanitizeSessionPhase(report, phase) {
  if (phase === 'baseline' || phase === 'signout')
    return sanitizePhaseReport(JSON.stringify(report), phase);
  const names = phase === 'prepare-ban' ? PREPARE_CASES : phase === 'check-ban' ? BAN_CASES : null;
  ensure(names && report?.projectRef === PROJECT_REF && report.functionSlug === FUNCTION_SLUG &&
    report.phase === phase && report.accountKind === 'ordinary' &&
    report.scope === 'genuine_auth_and_disabled_candidate_only' && report.fullStageAQualified === false &&
    report.appleLifecycleQualified === false && report.fullAppDeletionQualified === false &&
    Array.isArray(report.results) && report.results.length === names.length && report.total === names.length,
  'invalid_session_phase_report');
  const allowedCodes = new Set([null, 'disabled', 'unauthorized', '42501', 'user_banned',
    'invalid_credentials', 'user_not_found', 'session_not_found', 'qualification_transport_failed',
    'unexpected_auth_error', 'unavailable']);
  const results = report.results.map((item, index) => {
    ensure(item && item.name === names[index] && typeof item.pass === 'boolean' &&
      (item.httpStatus === null || (Number.isInteger(item.httpStatus) && item.httpStatus >= 100 && item.httpStatus <= 599)) &&
      ['auth', 'handler', 'postgrest', 'gateway', 'auth_or_transport'].includes(item.layer) &&
      allowedCodes.has(item.responseCode), 'invalid_session_phase_report');
    if (item.pass) {
      const expected = phase === 'prepare-ban'
        ? [[200, 'auth', null], [200, 'handler', 'disabled']][index]
        : [[401, 'handler', 'unauthorized'], [403, 'postgrest', '42501'], [403, 'auth', 'user_banned']][index];
      const statusMatches = phase === 'check-ban' && index === 2
        ? [400, 403].includes(item.httpStatus) : item.httpStatus === expected[0];
      ensure(statusMatches && item.layer === expected[1] && item.responseCode === expected[2],
        'invalid_session_phase_report');
    }
    return { name: names[index], pass: item.pass, httpStatus: item.httpStatus,
      layer: item.layer, responseCode: item.responseCode };
  });
  ensure(report.passed === results.filter((item) => item.pass).length, 'invalid_session_phase_report');
  return { projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG, phase, accountKind: 'ordinary',
    scope: 'genuine_auth_and_disabled_candidate_only', fullStageAQualified: false,
    appleLifecycleQualified: false, fullAppDeletionQualified: false,
    passed: report.passed, total: names.length, results };
}

async function statesAndClaims(paths, configs, now, expectedStages = { a: 'awaiting_ban', b: 'awaiting_ban' }) {
  const states = {}, claims = {};
  for (const alias of ALIASES) {
    const state = await readPrivateJson(statePath(paths, alias));
    ensure(state?.version === 1 && state.projectRef === PROJECT_REF && state.functionSlug === FUNCTION_SLUG &&
      state.alias === 'ordinary' && state.stage === expectedStages[alias] &&
      state.emailHash === hash(configs[alias].accounts.ordinary.email), 'private_session_identity_mismatch');
    const claim = tokenClaims(state.accessToken, now());
    ensure(claim.sub === state.subject && claim.aal === 'aal1', 'private_session_identity_mismatch');
    states[alias] = state; claims[alias] = claim;
  }
  ensure(claims.a.sub !== claims.b.sub && claims.a.session_id !== claims.b.session_id,
    'distinct_genuine_sessions_required');
  return { states, claims };
}

export async function runPreparation({ env = process.env, now = () => Date.now(),
  currentCommit = currentSource, phaseRunner = runPhase } = {}) {
  process.umask(0o077);
  const serialized = env.SOLAPATH_STAGING_SESSION_CONFIG_JSON;
  delete env.SOLAPATH_STAGING_SESSION_CONFIG_JSON;
  let paths, pathsCreated = false;
  let report = { command: 'prepare', status: 'blocked', code: 'manual_session_context_required', ...limitations() };
  try {
    assertManualContext(env, currentCommit());
    paths = pathsFor(env);
    ensure(!entryExists(paths.private) && !entryExists(paths.evidence), 'fresh_runner_directories_required');
    mkdirSync(paths.private, { mode: 0o700 });
    mkdirSync(paths.evidence, { mode: 0o700 });
    pathsCreated = true;
    report = { ...baseReport(env, 'prepare', now), status: 'blocked', phases: [] };
    const configs = validateSessionConfig(serialized, now());
    for (const alias of ALIASES) {
      await writePrivateJson(configPath(paths, alias), configs[alias]);
      for (const phase of PREPARATION_PHASES) {
        const clean = sanitizeSessionPhase(await phaseRunner(configs[alias], phase, 'ordinary',
          statePath(paths, alias), { now }), phase);
        report.phases.push({ accountAlias: alias, ...clean });
        writeEvidence(paths, 'preparation.json', report);
        ensure(clean.passed === clean.total, 'session_preparation_phase_failed');
      }
    }
    const { claims } = await statesAndClaims(paths, configs, now);
    const preparedAt = now();
    const deadline = Math.min(preparedAt + MAX_WAIT_MS, claims.a.exp * 1000 - 60000,
      claims.b.exp * 1000 - 60000);
    ensure(deadline - preparedAt >= 120000, 'insufficient_operator_window');
    const state = { version: 1, ...contextOf(env), nonce: randomBytes(24).toString('hex'),
      stage: 'prepared', preparedAt, deadline,
      stateHashes: Object.fromEntries(ALIASES.map((alias) => [alias, hash(readFileSync(statePath(paths, alias)))])),
      configHashes: Object.fromEntries(ALIASES.map((alias) => [alias, hash(readFileSync(configPath(paths, alias)))])) };
    await writePrivateJson(join(paths.private, 'context.json'), state);
    report = { ...report, status: 'prepared', preflightObservedAtUtc: new Date(Date.parse(configs.a.preflight.checkedAt)).toISOString(),
      preparedAtUtc: new Date(preparedAt).toISOString(), deadlineUtc: new Date(deadline).toISOString(),
      privateFilesRetainedOnlyInRunningJob: true };
    writeEvidence(paths, 'preparation.json', report);
    writeEvidence(paths, 'readiness.json', { ...baseReport(env, 'prepare', now), status: 'awaiting_operator',
      preparationStartedAtUtc: report.checkedAtUtc, preparedAtUtc: report.preparedAtUtc,
      deadlineUtc: report.deadlineUtc, ordinarySessionCount: 2,
      positiveCandidateControlsPassed: true, accountAliasToBan: 'a',
      operatorSteps: ['verify_two_exact_fixture_sessions', 'record_positive_and_crossed_bridge_pairs',
        'ban_only_fixture_a_through_dashboard'], privateFilesRetainedOnlyInRunningJob: true });
  } catch (error) {
    report = { ...report, status: 'blocked', code: failureCode(error) };
    if (pathsCreated) {
      try { writeEvidence(paths, 'preparation.json', report); } catch { /* No unsafe output path. */ }
      try { ownedDirectory(paths.private); rmSync(paths.private, { recursive: true, force: true }); }
      catch { /* Independent always cleanup remains required. */ }
    }
  }
  return report;
}

async function requestStatus(config, state, fetchImpl, now) {
  tokenClaims(state.accessToken, now());
  const response = await guardedFetch(fetchImpl)(ORIGIN + '/functions/v1/' + FUNCTION_SLUG,
    { method: 'POST', headers: { apikey: config.publishableKey, Authorization: 'Bearer ' + state.accessToken,
      Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'status' }) });
  let body = null;
  try { body = await response.json(); } catch { /* A malformed response cannot pass. */ }
  tokenClaims(state.accessToken, now());
  return { httpStatus: response.status, body };
}

export async function waitForBan({ configs, states, deadline, now = () => Date.now(),
  fetchImpl = fetch, wait = delay }) {
  let polls = 0;
  while (true) {
    ensure(now() < deadline && polls < Math.ceil(MAX_WAIT_MS / POLL_MS), 'operator_window_expired');
    for (const alias of ALIASES) tokenClaims(states[alias].accessToken, now());
    const response = await requestStatus(configs.a, states.a, fetchImpl, now);
    polls += 1;
    ensure(now() < deadline, 'operator_window_expired');
    if (response.httpStatus === 401 && exactKeys(response.body, ['status']) &&
      response.body.status === 'unauthorized') return { polls };
    ensure(checkResponse(response, { httpStatus: 200, disabled: true }), 'unexpected_ban_wait_response');
    await wait(Math.min(POLL_MS, Math.max(0, deadline - now())));
  }
}

async function loadPrepared(paths, env, now) {
  ownedDirectory(paths.private); ownedDirectory(paths.evidence);
  const state = await readPrivateJson(join(paths.private, 'context.json'));
  const current = contextOf(env);
  ensure(state?.version === 1 && state.stage === 'prepared' &&
    Object.entries(current).every(([key, value]) => state[key] === value) &&
    /^[0-9a-f]{48}$/.test(state.nonce ?? '') && Number.isFinite(state.preparedAt) &&
    Number.isFinite(state.deadline) && state.preparedAt <= now() && state.deadline > now() &&
    state.deadline <= state.preparedAt + MAX_WAIT_MS, 'same_job_prepared_state_required');
  const configs = {};
  for (const alias of ALIASES) {
    configs[alias] = await readPrivateJson(configPath(paths, alias));
    validateConfig(configs[alias], now());
    ensure(exactKeys(configs[alias].accounts, ['ordinary']), 'two_ordinary_accounts_required');
  }
  const saved = await statesAndClaims(paths, configs, now);
  for (const alias of ALIASES) ensure(
    state.configHashes?.[alias] === hash(readFileSync(configPath(paths, alias))) &&
    state.stateHashes?.[alias] === hash(readFileSync(statePath(paths, alias))),
    'private_state_changed_after_preparation');
  ensure(state.deadline <= Math.min(saved.claims.a.exp, saved.claims.b.exp) * 1000 - 60000,
    'operator_deadline_exceeds_token_lifetime');
  return { state, configs, ...saved };
}

export async function runBanChecks({ env = process.env, now = () => Date.now(),
  currentCommit = currentSource, phaseRunner = runPhase, fetchImpl = fetch, wait = delay } = {}) {
  delete env.SOLAPATH_STAGING_SESSION_CONFIG_JSON;
  let paths;
  let report = { command: 'check-ban', status: 'blocked', code: 'manual_session_context_required', ...limitations() };
  try {
    assertManualContext(env, currentCommit());
    paths = pathsFor(env);
    const { state, configs, states } = await loadPrepared(paths, env, now);
    report = { ...baseReport(env, 'check-ban', now), status: 'waiting',
      preparedAtUtc: new Date(state.preparedAt).toISOString(), deadlineUtc: new Date(state.deadline).toISOString() };
    // Durable transition prevents a repeated invocation from renewing the window.
    state.stage = 'checking';
    await writePrivateJson(join(paths.private, 'context.json'), state);
    writeEvidence(paths, 'ban.json', report);
    const waited = await waitForBan({ configs, states, deadline: state.deadline, now, fetchImpl, wait });
    const ban = sanitizeSessionPhase(await phaseRunner(configs.a, 'check-ban', 'ordinary',
      statePath(paths, 'a'), { now, fetchImpl }), 'check-ban');
    ensure(now() < state.deadline, 'operator_window_expired');
    for (const alias of ALIASES) tokenClaims(states[alias].accessToken, now());
    const peer = await requestStatus(configs.b, states.b, fetchImpl, now);
    const peerResult = resultFor('unbanned_peer_disabled_status', peer,
      checkResponse(peer, { httpStatus: 200, disabled: true }));
    // Do not allow arbitrary server error codes into this custom result.
    const safePeer = { name: peerResult.name, pass: peerResult.pass, httpStatus: peerResult.httpStatus,
      layer: peerResult.pass ? 'handler' : 'unclassified',
      responseCode: peerResult.pass ? 'disabled' : null };
    for (const alias of ALIASES) tokenClaims(states[alias].accessToken, now());
    ensure(now() < state.deadline, 'operator_window_expired');
    const passed = ban.passed === ban.total && safePeer.pass;
    report = { ...report, status: passed ? 'passed' : 'failed', completedAtUtc: new Date(now()).toISOString(),
      polls: waited.polls, results: [...ban.results, safePeer], passed: ban.passed + Number(safePeer.pass),
      total: ban.total + 1, banBoundaryVerified: passed };
    state.stage = passed ? 'checked' : 'failed';
    await writePrivateJson(join(paths.private, 'context.json'), state);
    writeEvidence(paths, 'ban.json', report);
  } catch (error) {
    report = { ...report, status: 'blocked', code: failureCode(error), banBoundaryVerified: false };
    if (paths) try { writeEvidence(paths, 'ban.json', report); } catch { /* Reject unsafe artifact paths. */ }
  }
  return report;
}

export async function cleanupSessionJob({ env = process.env, now = () => Date.now() } = {}) {
  delete env.SOLAPATH_STAGING_SESSION_CONFIG_JSON;
  let report = { command: 'cleanup', status: 'blocked', privateFilesRemoved: false, ...limitations() };
  try {
    // Cleanup must survive a failed source/harness check. It still requires
    // this exact manual job and the fixed owned external directory.
    assertJobContext(env);
    const paths = pathsFor(env);
    if (entryExists(paths.private)) {
      ownedDirectory(paths.private);
      // The fixed owned directory is the only deletion target. rm does not
      // follow nested symlinks; a symlink replacing the root is rejected above.
      rmSync(paths.private, { recursive: true, force: true });
    }
    if (!entryExists(paths.evidence)) mkdirSync(paths.evidence, { mode: 0o700 });
    ownedDirectory(paths.evidence);
    report = { ...baseReport(env, 'cleanup', now), status: 'cleaned', privateFilesRemoved: !entryExists(paths.private) };
    ensure(report.privateFilesRemoved, 'private_cleanup_failed');
    writeEvidence(paths, 'cleanup.json', report);
  } catch (error) { report = { ...report, status: 'blocked', code: failureCode(error) }; }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // Best effort for ordinary cancellation; the workflow's independent always
  // step is still required, and a hard kill cannot guarantee a receipt.
  let stopping = false;
  for (const [signal, status] of [['SIGINT', 130], ['SIGTERM', 143]]) process.once(signal, async () => {
    if (stopping) return;
    stopping = true;
    const report = await cleanupSessionJob();
    console.log(JSON.stringify(report));
    process.exit(status);
  });
  try {
    const command = process.argv[2];
    ensure(process.argv.length === 3 && ['prepare', 'check-ban', 'cleanup'].includes(command),
      'session_command_required');
    const report = await ({ prepare: runPreparation, 'check-ban': runBanChecks, cleanup: cleanupSessionJob })[command]();
    console.log(JSON.stringify(report, null, 2));
    if (!['prepared', 'passed', 'cleaned'].includes(report.status)) process.exitCode = 1;
  } catch {
    console.error(JSON.stringify({ status: 'blocked', code: 'session_command_failed', ...limitations() }));
    process.exitCode = 1;
  }
}
