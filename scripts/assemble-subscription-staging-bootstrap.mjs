// Offline assembly only. This script never opens a database or network connection.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync, realpathSync, existsSync} from 'node:fs';
import {resolve, relative, isAbsolute} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const repositoryRoot = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const lockRelativePath = 'tests/subscriptions/staging-bootstrap-source.json';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const inside = (root, path) => {
  const r = relative(root, path);
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
};
const fail = message => { throw new Error(message); };
const identifier = value => {
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_]*$/.test(value)) fail('invalid_sql_identifier');
  return '"' + value + '"';
};
const literal = value => "'" + String(value).replaceAll("'", "''") + "'";

// Recognize complete top-level PostgreSQL statements, including dollar bodies,
// quoted identifiers, escaped strings and nested comments. No SQL is evaluated.
export function sqlStatements(source) {
  const statements = [];
  let start = -1, i = 0, state = 'code', tag = '', depth = 0, escapeString = false;
  while (i < source.length) {
    const c = source[i], next = source[i + 1];
    if (state === 'line') {
      if (c === '\n') state = 'code';
      i++; continue;
    }
    if (state === 'block') {
      if (c === '/' && next === '*') { depth++; i += 2; continue; }
      if (c === '*' && next === '/') { if (--depth === 0) state = 'code'; i += 2; continue; }
      i++; continue;
    }
    if (state === 'single') {
      if (escapeString && c === '\\') { i += 2; continue; }
      if (c === "'" && next === "'") { i += 2; continue; }
      if (c === "'") state = 'code';
      i++; continue;
    }
    if (state === 'double') {
      if (c === '"' && next === '"') { i += 2; continue; }
      if (c === '"') state = 'code';
      i++; continue;
    }
    if (state === 'dollar') {
      if (source.startsWith(tag, i)) { i += tag.length; state = 'code'; }
      else i++;
      continue;
    }
    if (c === '-' && next === '-') { state = 'line'; i += 2; continue; }
    if (c === '/' && next === '*') { state = 'block'; depth = 1; i += 2; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (start === -1) start = i;
    if (c === "'") {
      escapeString = i > 0 && /[eE]/.test(source[i - 1]) &&
        (i < 2 || !/[a-zA-Z0-9_$]/.test(source[i - 2]));
      state = 'single'; i++; continue;
    }
    if (c === '"') { state = 'double'; i++; continue; }
    if (c === '$') {
      const match = source.slice(i).match(/^(?:\$\$|\$[a-zA-Z_][a-zA-Z0-9_]*\$)/);
      if (match) { tag = match[0]; state = 'dollar'; i += tag.length; continue; }
    }
    if (c === ';') {
      const end = i + 1;
      statements.push({
        startByte: Buffer.byteLength(source.slice(0, start)),
        endByte: Buffer.byteLength(source.slice(0, end)),
        text: source.slice(start, end),
      });
      start = -1;
    }
    i++;
  }
  if (!['code', 'line'].includes(state) || start !== -1) fail('incomplete_sql_statement');
  return statements;
}

function guards(expected) {
  const publicNames = expected.publicTables.map(literal).join(',');
  const privateNames = expected.privateTables.map(literal).join(',');
  const profileNames = expected.profileColumns.map(literal).join(',');
  const tableCount = expected.publicTables.length + expected.privateTables.length;
  const policyCount = Object.values(expected.policies).reduce((n, names) => n + names.length, 0);
  const preflight = [
    '-- Caller MUST apply this body and candidate.sql in the same transaction.',
    'SET LOCAL search_path = public, extensions;',
    'SET LOCAL statement_timeout = \'120s\';',
    'DO $staging_preflight$',
    'BEGIN',
    " IF to_regclass('auth.users') IS NULL OR to_regclass('auth.sessions') IS NULL",
    " OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('auth.jwt()') IS NULL",
    " OR to_regprocedure('extensions.gen_random_bytes(integer)') IS NULL THEN",
    "  RAISE EXCEPTION 'native_supabase_auth_or_crypto_required';",
    ' END IF;',
    " IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon')",
    " OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated')",
    " OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN",
    "  RAISE EXCEPTION 'native_supabase_roles_required';",
    ' END IF;',
    " IF to_regnamespace('private') IS NOT NULL OR to_regnamespace('billing_candidate') IS NOT NULL THEN",
    "  RAISE EXCEPTION 'staging_application_schema_must_be_absent';",
    ' END IF;',
    " IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
    " WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f','S')) THEN",
    "  RAISE EXCEPTION 'staging_public_relations_must_be_absent';",
    ' END IF;',
    " IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace",
    " WHERE n.nspname='public' AND NOT EXISTS (SELECT 1 FROM pg_depend d",
    " WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')) THEN",
    "  RAISE EXCEPTION 'staging_public_application_functions_must_be_absent';",
    ' END IF;',
    ' IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM auth.sessions) THEN',
    "  RAISE EXCEPTION 'staging_auth_must_be_empty_before_bootstrap';",
    ' END IF;',
    'END;',
    '$staging_preflight$;',
  ].join('\n');
  const checks = [
    'DO $staging_postconditions$',
    'BEGIN',
    " IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
    " WHERE c.relkind IN ('r','p') AND ((n.nspname='public' AND c.relname IN (" + publicNames + "))",
    " OR (n.nspname='private' AND c.relname IN (" + privateNames + ')))) <> ' + tableCount + ' THEN',
    "  RAISE EXCEPTION 'staging_foundation_table_set_incomplete';",
    ' END IF;',
    " IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
    " WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p') AND NOT c.relrowsecurity) THEN",
    "  RAISE EXCEPTION 'staging_foundation_requires_rls';",
    ' END IF;',
    " IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid",
    " JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND NOT t.tgisinternal) THEN",
    "  RAISE EXCEPTION 'staging_foundation_user_triggers_forbidden';",
    ' END IF;',
    " IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
    " WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p')",
    " AND has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE')) THEN",
    "  RAISE EXCEPTION 'staging_foundation_anon_table_access';",
    ' END IF;',
    " IF has_schema_privilege('anon','private','USAGE')",
    " OR has_table_privilege('authenticated','private.app_admins','SELECT,INSERT,UPDATE,DELETE') THEN",
    "  RAISE EXCEPTION 'staging_foundation_private_registry_exposed';",
    ' END IF;',
    " IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public'",
    " AND table_name='profiles' AND column_name IN (" + profileNames + ')) <> ' + expected.profileColumns.length + ' THEN',
    "  RAISE EXCEPTION 'staging_profile_columns_incomplete';",
    ' END IF;',
    " IF (SELECT count(*) FROM pg_policies WHERE schemaname='public') <> " + policyCount + ' THEN',
    "  RAISE EXCEPTION 'staging_policy_set_unexpected';",
    ' END IF;',
  ];
  for (const [table, policies] of Object.entries(expected.policies)) {
    checks.push(
      " IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=" + literal(table),
      ' AND policyname IN (' + policies.map(literal).join(',') + ") AND permissive='PERMISSIVE'",
      " AND roles=ARRAY['authenticated']::name[]) <> " + policies.length + ' THEN',
      "  RAISE EXCEPTION 'staging_authoritative_policy_missing';",
      ' END IF;',
    );
  }
  for (const table of expected.publicTables) {
    checks.push(' IF EXISTS (SELECT 1 FROM public.' + identifier(table) + ') THEN',
      "  RAISE EXCEPTION 'staging_foundation_seed_rows_forbidden';", ' END IF;');
  }
  for (const table of expected.privateTables) {
    checks.push(' IF EXISTS (SELECT 1 FROM private.' + identifier(table) + ') THEN',
      "  RAISE EXCEPTION 'staging_foundation_seed_rows_forbidden';", ' END IF;');
  }
  checks.push('END;', '$staging_postconditions$;');
  return {preflight, postflight: checks.join('\n')};
}

export function buildBootstrap({sourceRoot = repositoryRoot} = {}) {
  const root = realpathSync(sourceRoot);
  const lockPath = resolve(root, lockRelativePath);
  const lockBytes = readFileSync(lockPath);
  const lock = JSON.parse(lockBytes);
  if (lock.schemaVersion !== 1 || lock.purpose !== 'candidate14_real_prerequisite_bootstrap' ||
      !Array.isArray(lock.sources) || !Array.isArray(lock.statements) ||
      !lock.sources.length || !lock.statements.length) fail('unsupported_source_lock');
  const sources = new Map(), selected = [], seenIds = new Set(), seenRanges = new Set();
  for (const source of lock.sources) {
    if (!/^[a-z][a-z0-9_-]*$/.test(source.id) || sources.has(source.id) ||
        !/^supabase\/migrations\/[0-9]{14}_[a-zA-Z0-9_.-]+\.sql$/.test(source.path)) fail('invalid_source_identity');
    const path = realpathSync(resolve(root, source.path));
    if (!inside(resolve(root, 'supabase/migrations'), path)) fail('source_path_outside_migrations');
    const bytes = readFileSync(path);
    if (bytes.length !== source.bytes || sha256(bytes) !== source.sha256) fail('source_digest_mismatch:' + source.id);
    const boundaries = new Map(sqlStatements(bytes.toString('utf8')).map(x => [x.startByte + ':' + x.endByte, x]));
    sources.set(source.id, {record: source, bytes, boundaries});
  }
  for (const statement of lock.statements) {
    const source = sources.get(statement.source);
    if (!source || !/^[a-z][a-z0-9_-]*$/.test(statement.id) || seenIds.has(statement.id) ||
        !Number.isSafeInteger(statement.startByte) || !Number.isSafeInteger(statement.endByte) ||
        statement.startByte < 0 || statement.endByte <= statement.startByte) fail('invalid_statement_identity');
    const range = statement.startByte + ':' + statement.endByte;
    if (!source.boundaries.has(range) || seenRanges.has(statement.source + ':' + range)) fail('statement_boundary_mismatch:' + statement.id);
    const bytes = source.bytes.subarray(statement.startByte, statement.endByte);
    if (sha256(bytes) !== statement.sha256) fail('statement_digest_mismatch:' + statement.id);
    const sql = bytes.toString('utf8');
    if (/\b(?:cron|net|vault)\s*\.|\b(?:dblink|http_post|http_get|http_request)\s*\(|https?:\/\/|tmdozaxdvammarxsxjai|\bcreate\s+(?:or\s+replace\s+)?trigger\b|\b(?:using|with\s+check)\s*\(\s*true\s*\)|^\s*(?:begin|commit|rollback)\s*;|^\s*\\/im.test(sql)) {
      fail('forbidden_statement_in_bootstrap:' + statement.id);
    }
    seenIds.add(statement.id); seenRanges.add(statement.source + ':' + range);
    selected.push({record: statement, source: source.record.path, sql});
  }
  const {preflight, postflight} = guards(lock.expected);
  const sql = [
    '-- SOLAPATH STAGING ONLY: real candidate14 prerequisite subset.',
    '-- Offline-generated body. Apply with candidate14 in ONE transaction.',
    '-- No Auth emulation, user seeds, notification triggers, jobs or production migration replay.',
    '-- Source lock SHA-256: ' + sha256(lockBytes),
    preflight,
    ...selected.map(x => '\n-- SOURCE ' + x.source + ' :: ' + x.record.id + '\n' + x.sql),
    '\n' + postflight,
    '',
  ].join('\n');
  let checkout = null;
  try {
    checkout = {
      commit: execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim(),
      tree: execFileSync('git', ['rev-parse', '--verify', 'HEAD^{tree}'], {cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim(),
    };
  } catch { /* Test fixtures may contain the pinned sources without a Git checkout. */ }
  const manifest = {
    schemaVersion: 1,
    status: 'requires_contained_database_validation_before_hosted_application',
    transactionContract: 'caller_must_apply_prerequisite_and_candidate14_in_one_transaction',
    sourceRevision: lock.sourceRevision,
    checkout,
    sourceLock: {file: lockRelativePath, sha256: sha256(lockBytes)},
    scope: lock.scope,
    expected: lock.expected,
    sources: lock.sources,
    statements: selected.map(x => ({...x.record, sourcePath: x.source})),
    assembled: {file: 'prerequisite.sql', bytes: Buffer.byteLength(sql), sha256: sha256(sql)},
  };
  return {sql, manifest};
}

export function writeBootstrap(target) {
  if (typeof target !== 'string' || !isAbsolute(target)) fail('explicit_absolute_output_directory_required');
  const destination = resolve(target);
  if (inside(repositoryRoot, destination)) fail('output_must_be_outside_repository');
  const {sql, manifest} = buildBootstrap();
  mkdirSync(destination, {recursive: true});
  if (inside(repositoryRoot, realpathSync(destination))) fail('output_must_be_outside_repository');
  for (const file of ['prerequisite.sql', 'manifest.json']) {
    if (existsSync(resolve(destination, file))) fail('output_already_exists:' + file);
  }
  writeFileSync(resolve(destination, 'prerequisite.sql'), sql, {flag: 'wx'});
  writeFileSync(resolve(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {flag: 'wx'});
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 3) fail('usage: node scripts/assemble-subscription-staging-bootstrap.mjs ABSOLUTE_OUTPUT_DIRECTORY');
  const manifest = writeBootstrap(process.argv[2]);
  console.log('Assembled ' + manifest.statements.length + ' pinned prerequisite statements; SHA-256 ' + manifest.assembled.sha256);
}
