// Builds a reviewed payload for Supabase apply_migration. Never applies it.
// The provider owns the outer transaction and migration-history write.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {buildExportSchema, STAGING_PROJECT, STAGING_PURPOSE} from './assemble-staging-export-schema.mjs';
import {sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');
const reviewedSql = '3ca7f5247ad2bb315e21b1a310bd737616ba1abe6b59b2220a6258f1af9f169c';
const reviewedSource = 'c81309cc837702c221d0ff3dc4dfb475f48382c3';
const maxAge = 15 * 60 * 1000;

export function prepareExportInstall({project, catalog, readiness, apiSettings, sourceCommit, now = Date.now()}) {
  assert.equal(sourceCommit, reviewedSource, 'unreviewed source');
  assert.equal(project.id, STAGING_PROJECT, 'wrong project');
  assert.equal(project.name, 'SOLAPATH Staging V2', 'unexpected project');
  assert.equal(project.status, 'ACTIVE_HEALTHY', 'project unavailable');
  assert.equal(project.database.postgres_engine, '17', 'unreviewed database engine');
  assert.equal(apiSettings.project, STAGING_PROJECT, 'wrong API configuration target');
  assert.deepEqual([...apiSettings.exposedSchemas].sort(), ['graphql_public', 'public']);
  assert.equal(apiSettings.privateSchemaExposed, false);
  assert.equal(apiSettings.billingSchemaExposed, false);
  for (const value of [catalog.observed_at_utc, readiness.observed_at_utc, apiSettings.observedAtUtc]) {
    const time = Date.parse(value);
    assert.ok(Number.isFinite(time) && time <= now && now - time <= maxAge, 'stale or invalid preflight');
  }
  const baseline = JSON.parse(read('tests/subscriptions/evidence/A17-V2-CATALOG-2026-12-11.json'));
  const lock = JSON.parse(read('tests/subscriptions/staging-export/schema-source-lock.json'));
  assert.deepEqual(catalog.tables, baseline.tables, 'catalog drift');
  assert.deepEqual(readiness.functions, lock.authorityFunctions, 'authority drift');
  assert.deepEqual(readiness.counts, {users: 0, profiles: 0, sessions: 0, app_admins: 0, households: 0}, 'accounts present');
  assert.deepEqual(readiness.controls, {grace: false, billing: false, binding: false, features: false}, 'release controls enabled');
  assert.equal(readiness.installer, 'postgres');
  assert.equal(readiness.cron_present, false);
  assert.equal(readiness.custom_auth_profile_triggers, 0);
  const candidate = buildExportSchema();
  assert.equal(sha(candidate.sql), reviewedSql, 'reviewed package drift');
  // These assertions supplement the independently verified management target;
  // neither a caller-provided setting nor this builder proves server identity.
  const query = `-- Staging-only management migration; transaction supplied by Supabase.\n` +
    `SET LOCAL solapath.staging_project = '${STAGING_PROJECT}';\n` +
    `SET LOCAL solapath.staging_purpose = '${STAGING_PURPOSE}';\n` + candidate.body;
  for (const {text} of sqlStatements(query)) {
    assert.doesNotMatch(text, /^(?:BEGIN|START TRANSACTION|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE SAVEPOINT|PREPARE TRANSACTION)\b/i);
  }
  return {project_id: STAGING_PROJECT, name: 'staging_a17_export_schema', query,
    identity: {schemaVersion: 1, reviewedSource, reviewedStandaloneSqlSha256: reviewedSql,
      querySha256: sha(query), queryBytes: Buffer.byteLength(query), target: STAGING_PROJECT,
      providerTransactionRequired: true, callerSettingsAreIdentityProof: false,
      newTables: 19, authenticatedSelectTables: 16, automaticApply: false}};
}
