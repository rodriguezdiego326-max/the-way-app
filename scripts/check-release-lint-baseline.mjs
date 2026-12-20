// This does NOT make raw lint green or approve a release. It verifies an
// explicitly reviewed, byte-pinned debt register without changing ESLint.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function blobDigest(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}
const findingKey = m => JSON.stringify([m.severity, m.ruleId, m.line, m.column, m.message]);

export function verifyBaseline(root, baseline, report, exitCode) {
  if (!Array.isArray(report) || !report.length || ![0, 1].includes(exitCode)) throw Error('invalid lint report or invocation');
  if (!baseline || !baseline.files || !Object.keys(baseline.files).length) throw Error('missing baseline');
  const expected = new Map();
  for (const [path, entry] of Object.entries(baseline.files)) {
    if (isAbsolute(path) || path.split('/').some(p => p === '..' || p === '.') || !/^[a-f0-9]{40}$/.test(entry.blob)) throw Error('invalid baseline path');
    if (blobDigest(readFileSync(resolve(root, path))) !== entry.blob) throw Error(`baseline bytes changed: ${path}`);
    if (!Array.isArray(entry.findings) || !entry.findings.length) throw Error(`empty baseline: ${path}`);
    const keys = entry.findings.map(findingKey);
    if (new Set(keys).size !== keys.length) throw Error(`duplicate baseline: ${path}`);
    expected.set(path, new Set(keys));
  }
  const seen = new Set();
  let errors = 0, warnings = 0;
  for (const item of report) {
    if (!item || typeof item.filePath !== 'string' || !isAbsolute(item.filePath) || !Array.isArray(item.messages)) throw Error('malformed lint result');
    const rel = relative(root, item.filePath);
    if (!rel || rel === '..' || rel.startsWith('..'+sep) || isAbsolute(rel)) throw Error('out-of-tree lint result');
    const path = rel.split(sep).join('/');
    if (seen.has(path)) throw Error(`duplicate lint result: ${path}`);
    seen.add(path);
    let e = 0, w = 0;
    for (const m of item.messages) {
      if (!m || m.fatal || ![1, 2].includes(m.severity) || typeof m.ruleId !== 'string' || !Number.isInteger(m.line) || !Number.isInteger(m.column) || typeof m.message !== 'string') throw Error(`invalid/fatal lint finding: ${path}`);
      if (m.severity === 2) e++; else w++;
      if (!expected.get(path)?.delete(findingKey(m))) throw Error(`unregistered ${m.ruleId} at ${path}:${m.line}:${m.column}`);
    }
    if (item.errorCount !== e || item.warningCount !== w || item.fatalErrorCount !== 0) throw Error(`lint counts inconsistent: ${path}`);
    errors += e; warnings += w;
  }
  for (const [path, remaining] of expected) if (remaining.size) throw Error(`baseline missing or changed: ${path}`);
  if (exitCode !== (errors ? 1 : 0)) throw Error('lint exit disagrees with findings');
  return { errors, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const baseline = JSON.parse(readFileSync(resolve(root, 'tests/subscriptions/release-host/offline-lint-baseline.json'), 'utf8'));
  const result = spawnSync(process.execPath, [resolve(root, 'node_modules/eslint/bin/eslint.js'), '.', '--format', 'json'], { cwd: root, encoding: 'utf8', maxBuffer: 32*1024*1024 });
  if (result.error || result.signal || ![0, 1].includes(result.status)) throw Error('ESLint execution unsuccessful');
  if (result.stderr) process.stderr.write(result.stderr);
  const report = JSON.parse(result.stdout);
  for (const file of report) for (const m of file.messages ?? []) console.log(`${relative(root,file.filePath)}:${m.line}:${m.column} ${m.severity===2?'error':'warning'} ${m.ruleId}: ${m.message}`);
  const counts = verifyBaseline(root, baseline, report, result.status);
  console.log(`Exact registered debt only: ${counts.errors} lint errors and ${counts.warnings} warnings. Raw lint remains nonzero; owner/release-lead disposition required.`);
}
