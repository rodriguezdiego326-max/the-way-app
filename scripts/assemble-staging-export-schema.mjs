// Offline A-17 candidate. This module never connects to a database or starts CI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, realpathSync, writeFileSync} from 'node:fs';
import {isAbsolute, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {buildDeletionExtension} from './assemble-deletion-extension.mjs';
import {sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const readDefault = path => readFileSync(resolve(root, path), 'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const array = values => 'ARRAY[' + values.map(quote).join(',') + ']::text[]';
const literal = value => quote(JSON.stringify(value)) + '::jsonb';
const lockPath = 'tests/subscriptions/staging-export/schema-source-lock.json';
export const SOURCE_LOCK_SHA256 = '8f3ef83e6bae3688499b168be63a0dc898dea9213d296243c53a21732112d1eb';
export const STAGING_PROJECT = 'axlfbhiedcrefyffmfvs';
export const STAGING_PURPOSE = 'a17-export-v1';

export function authorityQuery(signatures) {
  return `SELECT jsonb_agg(jsonb_build_object(
    'signature', p.oid::regprocedure::text, 'owner', pg_get_userbyid(p.proowner),
    'language', l.lanname, 'volatility', p.provolatile, 'security_definer', p.prosecdef,
    'configuration', p.proconfig, 'body_sha256', encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),
    'anonymous_execute', has_function_privilege('anon',p.oid,'EXECUTE'),
    'authenticated_execute', has_function_privilege('authenticated',p.oid,'EXECUTE'),
    'service_execute', has_function_privilege('service_role',p.oid,'EXECUTE')
  ) ORDER BY p.oid::regprocedure::text) AS functions
  FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
  WHERE p.oid=ANY(ARRAY[${signatures.map(s => `${quote(s)}::regprocedure`).join(',')}])`;
}

export function buildExportSchema({read = readDefault} = {}) {
  const rawLock = read(lockPath);
  assert.equal(sha(rawLock), SOURCE_LOCK_SHA256, 'export schema source lock drift');
  const lock = JSON.parse(rawLock);
  assert.equal(lock.projectRef, STAGING_PROJECT);
  const tables = [...lock.exportTables, ...lock.dependencyTables].sort();
  assert.equal(tables.length, 19);
  assert.equal(new Set(tables).size, 19);
  assert.equal(lock.exportTables.length, 16);
  for (const table of tables) assert.match(table, /^[a-z][a-z_]+$/);
  for (const input of [...lock.sourceInputs, lock.familySource]) {
    assert.equal(sha(read(input.path)), input.sha256, 'source drift: ' + input.path);
  }
  const deletion = buildDeletionExtension({withTranslation: true, read});
  assert.equal(deletion.sha256, lock.deletionPackageSha256);
  const selected = sqlStatements(deletion.sql).flatMap(({text}) => {
    const match = /^(?:CREATE TABLE (?:IF NOT EXISTS )?|ALTER TABLE )(?:public\.)?(\w+)/i.exec(text);
    return match && tables.includes(match[1]) && !/ENABLE ROW LEVEL SECURITY/i.test(text)
      ? [{table: match[1], text}] : [];
  });
  const family = sqlStatements(read(lock.familySource.path)).filter(s => /^CREATE TABLE family_prayers\s*\(/.test(s.text));
  assert.equal(family.length, 1);
  selected.push({table: 'family_prayers', text: family[0].text});
  assert.deepEqual(selected.map(s => ({table: s.table, sha256: sha(s.text)})), lock.selectedDdl);
  assert.deepEqual(selected.filter(s => /^CREATE TABLE/i.test(s.text)).map(s => s.table).sort(), tables);
  // On a fresh, reviewed schema a collision must fail, never silently skip DDL.
  const ddl = selected.map(s => s.text.replace(/^CREATE TABLE IF NOT EXISTS /i, 'CREATE TABLE '));
  const baseline = JSON.parse(read('tests/subscriptions/evidence/A17-V2-CATALOG-2026-12-11.json')).tables;
  assert.equal(baseline.length, 24);
  const catalog = read('tests/subscriptions/staging-export/catalog-query.sql').trim().replace(/;$/, '');
  const signatures = lock.authorityFunctions.map(f => f.signature);
  const functions = authorityQuery(signatures);
  const expectedFunctions = [...lock.authorityFunctions].sort((a, b) => a.signature.localeCompare(b.signature));
  const sameAuthority = `IF (${functions}) IS DISTINCT FROM ${literal(expectedFunctions)}
    THEN RAISE EXCEPTION 'a17_authority_drift'; END IF;`;
  const sameBaseline = post => `IF (SELECT ${post
    ? `jsonb_agg(inventory_item.value ORDER BY inventory_item.value->>'schema',inventory_item.value->>'table') FROM (${catalog}) c,
       LATERAL jsonb_array_elements(c.inventory->'tables') AS inventory_item(value)
       WHERE NOT (inventory_item.value->>'schema'='public' AND inventory_item.value->>'table'=ANY(${array(tables)}))`
    : `inventory->'tables' FROM (${catalog}) c`}) IS DISTINCT FROM ${literal(baseline)}
    THEN RAISE EXCEPTION 'a17_baseline_drift'; END IF;`;
  const controls = `IF billing_candidate.release_enabled() IS DISTINCT FROM false
    OR (SELECT count(*) FROM billing_candidate.purchase_binding_config) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config) <> 1
    OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled) <> 1
    THEN RAISE EXCEPTION 'a17_release_controls_not_off'; END IF;`;
  const tableList = tables.map(t => 'public.' + t).join(', ');
  const lockTables = ['auth.users', 'auth.sessions', ...baseline.filter(t => t.kind === 'r').map(t => t.schema + '.' + t.table)];
  const access = read('tests/subscriptions/staging-export/schema-access.sql');
  const helper = sqlStatements(access).find(s => /^CREATE FUNCTION private\.staging_export_actor/.test(s.text)).text;
  const helperBody = /AS \$\$([\s\S]+)\$\$;/.exec(helper)[1];
  const body = `-- STAGING V2 ONLY. Independently verify the management connection's project ID.
-- The two caller settings are operator assertions, NOT a proof of server identity.
-- Reviewed source subset: 19 empty tables; authenticated SELECT on 16; no writes.
SET LOCAL search_path = public, extensions, pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '45s';
DO $target$
BEGIN
  IF current_user <> 'postgres'
    OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${STAGING_PROJECT}'
    OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${STAGING_PURPOSE}'
    THEN RAISE EXCEPTION 'a17_staging_target_required'; END IF;
END $target$;
LOCK TABLE ${lockTables.join(', ')} IN SHARE MODE;
DO $pre$
BEGIN
  ${sameBaseline(false)}
  ${sameAuthority}
  ${controls}
  IF EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM auth.sessions)
    OR EXISTS (SELECT FROM public.profiles) OR EXISTS (SELECT FROM public.family_profiles)
    OR EXISTS (SELECT FROM private.app_admins)
    OR to_regclass('cron.job') IS NOT NULL
    OR EXISTS (SELECT FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('auth.users'::regclass,'public.profiles'::regclass))
    OR EXISTS (SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,'public','CREATE'))
    THEN RAISE EXCEPTION 'a17_empty_isolated_staging_required'; END IF;
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname='staging_export_actor')
    OR EXISTS (SELECT FROM unnest(${array(tables)}) t WHERE to_regclass('public.'||t) IS NOT NULL)
    THEN RAISE EXCEPTION 'a17_existing_objects'; END IF;
END $pre$;

${ddl.join('\n')}
${tables.map(t => 'ALTER TABLE public.' + t + ' ENABLE ROW LEVEL SECURITY;').join('\n')}
REVOKE ALL ON TABLE ${tableList} FROM PUBLIC, anon, authenticated, service_role;
${access}
DO $post$
DECLARE t record; r text; populated boolean;
BEGIN
  ${sameBaseline(true)}
  ${sameAuthority}
  ${controls}
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace='public'::regnamespace
    AND c.relname=ANY(${array(tables)}) AND c.relkind='r' AND c.relrowsecurity
    AND c.relowner='postgres'::regrole AND NOT EXISTS
      (SELECT FROM pg_trigger WHERE tgrelid=c.oid AND NOT tgisinternal)) <> 19
    THEN RAISE EXCEPTION 'a17_table_isolation_mismatch'; END IF;
  FOR t IN SELECT c.oid,c.relname FROM pg_class c
    WHERE c.relnamespace='public'::regnamespace AND c.relname=ANY(${array(tables)})
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT FROM public.%I)',t.relname) INTO populated;
    IF populated THEN RAISE EXCEPTION 'a17_tables_not_empty'; END IF;
    FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF has_table_privilege(r,t.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege(r,t.oid,'INSERT,UPDATE,REFERENCES')
        OR has_table_privilege(r,t.oid,'SELECT') IS DISTINCT FROM
          (r='authenticated' AND t.relname=ANY(${array(lock.exportTables)}))
        OR has_any_column_privilege(r,t.oid,'SELECT') IS DISTINCT FROM
          (r='authenticated' AND t.relname=ANY(${array(lock.exportTables)}))
        THEN RAISE EXCEPTION 'a17_grant_mismatch'; END IF;
    END LOOP;
    IF (SELECT count(*) FROM pg_policy WHERE polrelid=t.oid) <>
        (CASE WHEN t.relname=ANY(${array(lock.exportTables)}) THEN 1 ELSE 0 END)
      OR EXISTS (SELECT FROM pg_policy WHERE polrelid=t.oid AND
        (polname <> 'a17_select_'||t.relname OR polcmd<>'r' OR NOT polpermissive
         OR polroles<>ARRAY['authenticated'::regrole::oid] OR polwithcheck IS NOT NULL))
      THEN RAISE EXCEPTION 'a17_policy_mismatch'; END IF;
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_proc WHERE oid='private.staging_export_actor()'::regprocedure
    AND proowner='postgres'::regrole AND prosecdef AND provolatile='s'
    AND proconfig=ARRAY['search_path=""']
    AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${sha(helperBody)}'
    AND NOT has_function_privilege('anon',oid,'EXECUTE')
    AND has_function_privilege('authenticated',oid,'EXECUTE')
    AND NOT has_function_privilege('service_role',oid,'EXECUTE'))
    THEN RAISE EXCEPTION 'a17_helper_mismatch'; END IF;
END $post$;
`;
  const sql = 'BEGIN;\n' + body + '\nCOMMIT;\n';
  return {body, sql, tables, exportTables: lock.exportTables, dependencyTables: lock.dependencyTables,
    manifest: {schemaVersion: 1, status: 'OFFLINE_CANDIDATE_NOT_APPLIED', projectRef: STAGING_PROJECT,
      purpose: STAGING_PURPOSE, baseCommit: lock.baseCommit, sourceLockSha256: SOURCE_LOCK_SHA256,
      sqlSha256: sha(sql), selectedSourceStatements: selected.length, existingRelations: baseline.length,
      exportTables: lock.exportTables, dependencyTables: lock.dependencyTables,
      installTransactionRequired: true, projectSettingsAreIdentityProof: false,
      hostedApplied: false, fixturesCreated: false, liveQualification: 'NOT_RUN', fullA17Pass: false}};
}

export function packageExportSchema(directory) {
  assert.ok(isAbsolute(directory), 'absolute external directory required');
  const actual = realpathSync(directory), outside = relative(realpathSync(root), actual);
  assert.equal(actual, directory, 'canonical directory required');
  assert.ok(outside === '..' || outside.startsWith('../'), 'output must be outside repository');
  assert.deepEqual(readdirSync(actual), [], 'output directory must be empty');
  const result = buildExportSchema();
  // wx refuses replacing any existing file, including a symlink.
  writeFileSync(resolve(actual, 'a17-staging-schema.sql'), result.sql, {flag: 'wx', mode: 0o600});
  writeFileSync(resolve(actual, 'a17-staging-schema-manifest.json'), JSON.stringify(result.manifest, null, 2) + '\n', {flag: 'wx', mode: 0o600});
  return result.manifest;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    assert.equal(process.argv.length, 3);
    const manifest = packageExportSchema(process.argv[2]);
    console.log(JSON.stringify({status: manifest.status, tables: 19, sqlSha256: manifest.sqlSha256, fullA17Pass: false}));
  } catch {
    console.error('staging_export_schema_blocked');
    process.exitCode = 1;
  }
}
