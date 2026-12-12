#!/usr/bin/env node
// Fixed-purpose manual Actions runner. This never creates or administers users.
// Do not print raw child output or secrets: reports are rebuilt from allowlists.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateConfig, PROJECT_REF, FUNCTION_SLUG, INVALID_JWT_FORMAT_CODE } from './verify-subscription-staging-auth.mjs';

export const PHASE_ORDER = ['baseline', 'mfa', 'signout'];
export const PRIVATE_DIRECTORY = 'solapath-staging-auth-private';
export const EVIDENCE_DIRECTORY = 'solapath-staging-auth-evidence';
const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const HARNESS = join(ROOT, 'scripts/verify-subscription-staging-auth.mjs');
const HARNESS_SHA256 = 'f839ef572a93be0d8492c139e469e3781ad3ce1b6c976689a1a298e9d95e2e97';
const REPOSITORY = 'rodriguezdiego326-max/the-way-app';
const RELEASE_REF = 'refs/heads/codex/ios-subscription-release-integration';
export const PHASE_CASES = {
  baseline: ['real_password_session_aal1', 'valid_session_disabled_status',
    'server_owned_role_aal1', 'owner_review_boundary_aal1', 'active_session_self_review_read',
    'synthetic_user_metadata_update', 'server_owned_role_metadata', 'owner_review_boundary_metadata',
    'preflight_options', 'unsupported_method', 'missing_bearer', 'invalid_bearer',
    'content_type_rejected', 'malformed_json_rejected', 'oversize_rejected',
    'extra_actor_rejected', 'invalid_claim_shape_rejected', 'family_list_disabled',
    'family_invite_disabled', 'family_accept_disabled', 'unrelated_family_revoke_false',
    'ordinary_direct_billing_release_enabled_denied', 'ordinary_direct_billing_check_active_session_denied'],
  mfa: ['real_totp_aal2_session', 'aal2_disabled_status', 'server_owned_role_aal2',
    'owner_review_boundary_aal2', 'server_owned_role_aal1', 'owner_review_boundary_aal1'],
  signout: ['before_signout_disabled_status', 'signed_out_bearer_api_denied',
    'signed_out_active_session_rpc_denied', 'signed_out_refresh_denied'],
};
const LAYERS = new Set(['handler', 'postgrest', 'gateway', 'auth_or_transport', 'auth']);
const CODES = new Set([null, 'disabled', 'unauthorized', 'invalid_request', 'too_large',
  'invalid_content_type', 'method_not_allowed', 'ok', 'unavailable', 'available',
  '42501', 'PGRST106', 'invalid_credentials', 'user_banned', 'user_not_found',
  'session_not_found', 'refresh_token_not_found', 'refresh_token_already_used',
  'mfa_verification_failed', 'mfa_challenge_expired', 'mfa_totp_enroll_not_enabled',
  'mfa_totp_verify_not_enabled', 'mfa_factor_not_found', 'over_request_rate_limit',
  'qualification_transport_failed', 'unexpected_auth_error']);
// Only these fixed validation labels may leave the configuration boundary.
// Never emit JSON parser messages, supplied values, lengths, or identifiers.
const CONFIGURATION_CODES = [
  'invalid_configuration', 'staging_target_mismatch', 'publishable_key_required',
  'invalid_preflight', 'fresh_no_outbound_preflight_required', 'invalid_accounts',
  'invalid_account', 'synthetic_email_required', 'strong_synthetic_password_required',
  'distinct_accounts_required',
];
class ConfigurationError extends Error {
  constructor(code) {
    super('manual_staging_auth_configuration_failed');
    this.code = code;
  }
}
function ensure(condition) {
  if (!condition) throw new Error('manual_staging_auth_precondition_failed');
}
function parseConfiguration(serialized, now) {
  if (serialized === undefined || serialized === '')
    throw new ConfigurationError('staging_auth_secret_missing');
  if (typeof serialized !== 'string')
    throw new ConfigurationError('staging_auth_secret_invalid_type');
  if (serialized.length > 32768)
    throw new ConfigurationError('staging_auth_secret_too_large');
  let configuration;
  try { configuration = JSON.parse(serialized); }
  catch { throw new ConfigurationError('staging_auth_configuration_invalid_json'); }
  try { validateConfig(configuration, now); }
  catch (error) {
    // Return the matching constant, never the caught exception's text.
    const code = CONFIGURATION_CODES.find((allowed) => error instanceof Error && error.message === allowed);
    throw new ConfigurationError(code ?? 'manual_staging_auth_configuration_failed');
  }
  if (Object.keys(configuration.accounts).length !== 1 || !configuration.accounts.ordinary)
    throw new ConfigurationError('ordinary_account_only_required');
  return configuration;
}
function isWithin(path, parent) {
  const part = relative(parent, path);
  return part === '' || (!part.startsWith('..') && !isAbsolute(part));
}
function writeReport(folder, name, data) {
  writeFileSync(join(folder, name), JSON.stringify(data, null, 2) + '\n',
    { flag: 'w', mode: 0o600 });
}

// The child may stop at the ordinary fixture control or before all MFA assertions. Only a
// single, bounded, exact blocked envelope may supply a fixed diagnostic.
const MFA_FAILURES = [
  'saved_phase_state_required', 'saved_state_identity_mismatch', 'mfa_phase_order',
  'saved_session_restore_failed', 'fresh_aal1_session_required', 'totp_enroll_failed',
  'totp_enrollment_response_limit', 'totp_enrollment_checkpoint_failed', 'invalid_totp_secret',
  'totp_challenge_failed', 'real_totp_verification_failed', 'real_aal2_session_required',
  'disabled_gate_control_failed', 'invalid_session', 'session_project_or_identity_mismatch',
  'unexpired_session_required_repeat_prepare_phase',
];
function failureCode(child, phase) {
  const fallback = 'harness_did_not_return_a_valid_sanitized_report';
  if (!['baseline', 'mfa'].includes(phase) || child.status !== 1 || child.error || child.signal || child.stdout !== '' ||
    typeof child.stderr !== 'string' || child.stderr.length > 512) return fallback;
  try {
    const data = JSON.parse(child.stderr);
    if (data?.status === 'blocked' && data.realAuthQualificationPass === false &&
      Object.keys(data).length === 3)
      return (phase === 'mfa' ? MFA_FAILURES :
        ['ordinary_fixture_not_empty', 'ordinary_self_review_control_failed'])
        .find((fixed) => data.code === fixed) ?? fallback;
  } catch { /* No child text or parser details may reach evidence. */ }
  return fallback;
}

// This validates the pinned harness's exact ordinary-account output vocabulary.
// Reconstructing fields also discards any unexpected extra response content.
export function sanitizePhaseReport(raw, phase) {
  ensure(PHASE_ORDER.includes(phase) && typeof raw === 'string' && raw.length <= 65536);
  const report = JSON.parse(raw);
  const names = PHASE_CASES[phase];
  ensure(report.projectRef === PROJECT_REF && report.functionSlug === FUNCTION_SLUG &&
    report.phase === phase && report.accountKind === 'ordinary' &&
    report.scope === 'genuine_auth_and_disabled_candidate_only' &&
    report.fullStageAQualified === false && report.appleLifecycleQualified === false &&
    report.fullAppDeletionQualified === false && Array.isArray(report.results) &&
    report.results.length === names.length && report.total === names.length);
  const results = report.results.map((item, index) => {
    ensure(item && item.name === names[index] && typeof item.pass === 'boolean' &&
      (item.httpStatus === null || (Number.isInteger(item.httpStatus) && item.httpStatus >= 100 && item.httpStatus <= 599)) &&
      ((LAYERS.has(item.layer) && CODES.has(item.responseCode)) ||
        (item.name === 'invalid_bearer' && item.httpStatus === 401 &&
          item.layer === 'platform_auth_preflight' && item.responseCode === INVALID_JWT_FORMAT_CODE)));
    return { name: names[index], pass: item.pass, httpStatus: item.httpStatus,
      layer: item.layer, responseCode: item.responseCode };
  });
  const passed = results.filter((item) => item.pass).length;
  ensure(report.passed === passed);
  if (phase === 'mfa') ensure(typeof report.enrollmentExceededDefaultLimit === 'boolean');
  return { projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG, phase, accountKind: 'ordinary',
    scope: 'genuine_auth_and_disabled_candidate_only', fullStageAQualified: false,
    appleLifecycleQualified: false, fullAppDeletionQualified: false,
    ...(phase === 'mfa' ? { enrollmentExceededDefaultLimit: report.enrollmentExceededDefaultLimit } : {}),
    passed, total: names.length, results };
}

export function assertManualContext(env, currentCommit) {
  ensure(env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === RELEASE_REF &&
    env.GITHUB_REPOSITORY === REPOSITORY && env.SOLAPATH_RUN_STAGING_AUTH === 'true' &&
    /^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? '') && env.GITHUB_SHA === currentCommit &&
    /^[0-9a-f]{40}$/.test(env.SOLAPATH_AUTH_WORKFLOW_SHA ?? '') &&
    /^[0-9]+$/.test(env.GITHUB_RUN_ID ?? '') && /^[0-9]+$/.test(env.GITHUB_RUN_ATTEMPT ?? ''));
}

export function runManualQualification({
  env = process.env,
  spawn = spawnSync,
  currentCommit = () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  now = () => new Date(),
} = {}) {
  process.umask(0o077);
  const startedAtUtc = now().toISOString();
  let privateFolder;
  let privateFolderCreated = false;
  let evidenceFolder;
  let summary;
  let configuration;
  try {
    assertManualContext(env, currentCommit());
    ensure(createHash('sha256').update(readFileSync(HARNESS)).digest('hex') === HARNESS_SHA256);
    ensure(typeof env.RUNNER_TEMP === 'string' && isAbsolute(env.RUNNER_TEMP));
    const temporaryRoot = realpathSync(env.RUNNER_TEMP);
    ensure(!isWithin(temporaryRoot, ROOT) && !isWithin(ROOT, temporaryRoot));
    privateFolder = join(temporaryRoot, PRIVATE_DIRECTORY);
    evidenceFolder = join(temporaryRoot, EVIDENCE_DIRECTORY);
    // Never read or overwrite an old run's private state.
    ensure(!existsSync(privateFolder) && !existsSync(evidenceFolder));
    mkdirSync(privateFolder, { mode: 0o700 });
    privateFolderCreated = true;
    mkdirSync(evidenceFolder, { mode: 0o700 });
    summary = {
      schemaVersion: 1, projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
      sourceCommit: env.GITHUB_SHA, workflowCommit: env.SOLAPATH_AUTH_WORKFLOW_SHA,
      runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
      startedAtUtc, finishedAtUtc: null,
      status: 'blocked', scope: 'ordinary_baseline_mfa_signout_only',
      phases: PHASE_ORDER.map((phase) => ({ phase, status: 'not_run' })),
      authPhaseAttempted: false, mfaPhaseAttempted: false,
      currentSessionSignoutVerified: false,
      privateFilesRemoved: false, requiresDashboardUserCleanup: true,
      dashboardUserDeletionVerified: false, fullStageAQualified: false,
      appleLifecycleQualified: false, fullAppDeletionQualified: false,
      deployedHostDigestVerifiedByWorkflow: false,
    };
    const serialized = env.SOLAPATH_STAGING_AUTH_CONFIG_JSON;
    delete env.SOLAPATH_STAGING_AUTH_CONFIG_JSON;
    configuration = parseConfiguration(serialized, now().getTime());
    // Record the supplied instant in canonical form, never a newer timestamp.
    // The operator's booleans are validated, not silently supplied or changed.
    summary.preflightObservedAtUtc = new Date(configuration.preflight.checkedAt).toISOString();
    const configPath = join(privateFolder, 'config.json');
    const statePath = join(privateFolder, 'state.json');
    writeFileSync(configPath, serialized, { mode: 0o600, flag: 'wx' });
    const childEnv = { ...env, SOLAPATH_STAGING_AUTH_CONFIG: configPath, SOLAPATH_STAGING_AUTH_STATE: statePath };
    delete childEnv.SOLAPATH_STAGING_AUTH_CONFIG_JSON;

    for (let index = 0; index < PHASE_ORDER.length; index += 1) {
      const phase = PHASE_ORDER[index];
      const phaseStartedAtUtc = now().toISOString();
      summary.authPhaseAttempted = true;
      if (phase === 'mfa') summary.mfaPhaseAttempted = true;
      // No shell; the phase and alias are fixed. stdout/stderr remain in memory
      // and are never copied to logs or uploaded as raw process output.
      const child = spawn(process.execPath, [HARNESS, phase, 'ordinary'], {
        cwd: ROOT, env: childEnv, encoding: 'utf8', timeout: 180000, maxBuffer: 262144,
        windowsHide: true,
      });
      let report = null;
      try { report = sanitizePhaseReport(child.stdout, phase); } catch { /* Write fixed failure metadata only. */ }
      const pass = child.status === 0 && !child.error && report && report.passed === report.total;
      summary.phases[index] = { phase, status: pass ? 'passed' : 'failed', startedAtUtc: phaseStartedAtUtc,
        finishedAtUtc: now().toISOString(), reportValidated: Boolean(report) };
      writeReport(evidenceFolder, phase + '.json', {
        sourceCommit: env.GITHUB_SHA, ...summary.phases[index],
        ...(report ? { report } : { code: failureCode(child, phase) }),
      });
      if (!pass) { summary.status = 'failed'; break; }
      if (phase === 'signout') summary.currentSessionSignoutVerified = true;
    }
    if (summary.phases.every((phase) => phase.status === 'passed')) summary.status = 'passed';
  } catch (error) {
    if (summary) {
      summary.status = 'blocked';
      summary.code = error instanceof ConfigurationError ? error.code : 'manual_staging_auth_precondition_failed';
    }
    // Never log the exception, secret, parsed configuration, or child buffers.
  } finally {
    delete env.SOLAPATH_STAGING_AUTH_CONFIG_JSON;
    configuration = undefined;
    let removed = false;
    if (privateFolderCreated) {
      try { rmSync(privateFolder, { recursive: true, force: true }); removed = !existsSync(privateFolder); }
      catch { /* The workflow's always step provides an independent cleanup backstop. */ }
    }
    if (summary) {
      summary.privateFilesRemoved = removed;
      if (!removed) summary.status = 'failed';
      summary.finishedAtUtc = now().toISOString();
      writeReport(evidenceFolder, 'run-summary.json', summary);
    }
  }
  return summary ?? { status: 'blocked', code: 'manual_staging_auth_precondition_failed',
    authPhaseAttempted: false, requiresDashboardUserCleanup: true,
    dashboardUserDeletionVerified: false, fullStageAQualified: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length === 3 && process.argv[2] === '--dry-run') {
      console.log(JSON.stringify({ projectRef: PROJECT_REF, functionSlug: FUNCTION_SLUG,
        networkRequests: 0, phases: PHASE_ORDER, accountKind: 'ordinary', realAuthQualificationPass: false }));
    } else {
      ensure(process.argv.length === 2);
      const summary = runManualQualification();
      console.log(JSON.stringify({ status: summary.status,
        ...(summary.code ? { code: summary.code } : {}),
        requiresDashboardUserCleanup: true, dashboardUserDeletionVerified: false }));
      if (summary.status !== 'passed') process.exitCode = 1;
    }
  } catch {
    console.error(JSON.stringify({ status: 'blocked', code: 'manual_staging_auth_runner_failed',
      requiresDashboardUserCleanup: true, dashboardUserDeletionVerified: false }));
    process.exitCode = 1;
  }
}
