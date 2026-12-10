import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve, join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildBootstrap, writeBootstrap, sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const lockPath = 'tests/subscriptions/staging-bootstrap-source.json';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const originalLock = JSON.parse(readFileSync(join(root, lockPath)));
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'solapath-bootstrap-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
}
function fixture(t) {
  const dir = temporary(t);
  mkdirSync(join(dir, dirname(lockPath)), {recursive: true});
  for (const source of originalLock.sources) {
    mkdirSync(dirname(join(dir, source.path)), {recursive: true});
    copyFileSync(join(root, source.path), join(dir, source.path));
  }
  const lock = structuredClone(originalLock);
  const save = () => writeFileSync(join(dir, lockPath), JSON.stringify(lock, null, 2) + '\n');
  save();
  return {dir, lock, save};
}
function appendStatement(lock, source, statement, id) {
  const bytes = readFileSync(join(root, source.path));
  lock.statements.push({
    id, source: source.id, startByte: statement.startByte, endByte: statement.endByte,
    sha256: hash(bytes.subarray(statement.startByte, statement.endByte)),
  });
}

test('repeat assembly is byte-identical and emits a verified body without execution', t => {
  const dir = temporary(t);
  const a = writeBootstrap(join(dir, 'first'));
  const b = writeBootstrap(join(dir, 'second'));
  const firstSql = readFileSync(join(dir, 'first/prerequisite.sql'));
  assert.deepEqual(firstSql, readFileSync(join(dir, 'second/prerequisite.sql')));
  assert.deepEqual(readFileSync(join(dir, 'first/manifest.json')), readFileSync(join(dir, 'second/manifest.json')));
  assert.equal(firstSql.length, a.assembled.bytes);
  assert.equal(hash(firstSql), a.assembled.sha256);
  assert.deepEqual(a, b);
  assert.equal(sqlStatements(firstSql.toString()).some(x => /^(?:begin|commit|rollback)\s*;/i.test(x.text)), false);
  assert.equal(/\b(?:net|vault|cron)\s*\.|https?:\/\/|tmdozaxdvammarxsxjai|\bcreate\s+trigger\b/i.test(firstSql.toString()), false);
  assert.equal(a.transactionContract, 'caller_must_apply_prerequisite_and_candidate14_in_one_transaction');
});

test('lexer keeps dollar-body and quoted semicolons inside one complete statement', () => {
  const source = "/* outer /* nested */ comment */ DO $body$ BEGIN PERFORM ';'; END; $body$;\n" +
    "SELECT 'it''s;ok', E'escape\\';still', \"semi;column\"; -- trailing comment\n";
  const statements = sqlStatements(source);
  assert.equal(statements.length, 2);
  assert.match(statements[0].text, /^DO \$body\$/);
  assert.match(statements[1].text, /^SELECT/);
  assert.throws(() => sqlStatements("SELECT 'unterminated;"), /incomplete_sql_statement/);
  assert.throws(() => sqlStatements('DO $body$ BEGIN NULL; END;'), /incomplete_sql_statement/);
  assert.throws(() => sqlStatements('SELECT 1'), /incomplete_sql_statement/);
});

test('any complete source-file drift is rejected before extraction', t => {
  const f = fixture(t), source = f.lock.sources[0];
  writeFileSync(join(f.dir, source.path), readFileSync(join(f.dir, source.path), 'utf8') + '\n-- drift\n');
  assert.throws(() => buildBootstrap({sourceRoot: f.dir}), /source_digest_mismatch/);
});

test('a modified statement digest is rejected even with a valid whole source hash', t => {
  const f = fixture(t);
  f.lock.statements[0].sha256 = '0'.repeat(64); f.save();
  assert.throws(() => buildBootstrap({sourceRoot: f.dir}), /statement_digest_mismatch/);
});

test('a partial statement cannot be authorized by changing its slice digest', t => {
  const f = fixture(t), statement = f.lock.statements[0];
  statement.endByte--;
  const source = f.lock.sources.find(x => x.id === statement.source);
  statement.sha256 = hash(readFileSync(join(f.dir, source.path)).subarray(statement.startByte, statement.endByte));
  f.save();
  assert.throws(() => buildBootstrap({sourceRoot: f.dir}), /statement_boundary_mismatch/);
});

test('historical allow-all policy is rejected even when fully source-pinned', t => {
  const f = fixture(t), source = f.lock.sources.find(x => x.id === 'profile_core');
  const statement = sqlStatements(readFileSync(join(root, source.path), 'utf8'))
    .find(x => x.text.startsWith('CREATE POLICY "anon_select_profiles"'));
  assert.ok(statement);
  appendStatement(f.lock, source, statement, 'forbidden_historical_policy'); f.save();
  assert.throws(() => buildBootstrap({sourceRoot: f.dir}), /forbidden_statement_in_bootstrap/);
});

test('a fully pinned real outbound scheduler is still forbidden', t => {
  const f = fixture(t);
  const sourcePath = 'supabase/migrations/20261108155423_build134_transcription_temp_audio_cleanup.sql';
  const bytes = readFileSync(join(root, sourcePath));
  const source = {id: 'forbidden_scheduler_source', path: sourcePath, bytes: bytes.length, sha256: hash(bytes)};
  f.lock.sources.push(source);
  copyFileSync(join(root, sourcePath), join(f.dir, sourcePath));
  const statement = sqlStatements(bytes.toString()).find(x => /^SELECT cron\.schedule\(/.test(x.text));
  assert.ok(statement);
  appendStatement(f.lock, source, statement, 'forbidden_scheduler'); f.save();
  assert.throws(() => buildBootstrap({sourceRoot: f.dir}), /forbidden_statement_in_bootstrap/);
});

test('source symlink cannot escape the pinned migration directory', t => {
  const f = fixture(t), source = f.lock.sources[0];
  const outside = join(f.dir, 'outside-source.sql');
  copyFileSync(join(f.dir, source.path), outside);
  rmSync(join(f.dir, source.path));
  symlinkSync(outside, join(f.dir, source.path));
  assert.throws(() => buildBootstrap({sourceRoot: f.dir}), /source_path_outside_migrations/);
});

test('existing output is never overwritten', t => {
  const dir = temporary(t), target = join(dir, 'output');
  writeBootstrap(target);
  const bytes = readFileSync(join(target, 'prerequisite.sql'));
  assert.throws(() => writeBootstrap(target), /output_already_exists/);
  assert.deepEqual(readFileSync(join(target, 'prerequisite.sql')), bytes);
});

test('relative and repository output paths are rejected, including a symlink', t => {
  const dir = temporary(t);
  assert.throws(() => writeBootstrap('relative-output'), /explicit_absolute_output_directory_required/);
  assert.throws(() => writeBootstrap(resolve(root)), /output_must_be_outside_repository/);
  const link = join(dir, 'repository-link');
  symlinkSync(root, link, 'dir');
  assert.throws(() => writeBootstrap(link), /output_must_be_outside_repository/);
});
