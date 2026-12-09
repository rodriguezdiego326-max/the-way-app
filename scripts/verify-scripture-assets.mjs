// Check exact reviewed bytes in source, web output, native public assets or IPA.
// This integrity gate does not grant a license or activate a commercial release.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const baseline = JSON.parse(readFileSync('tests/subscriptions/scripture-asset-baseline.json', 'utf8'));
const root = resolve(process.argv[2] ?? 'src/data/bible');
function enumerate(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = prefix + entry.name;
    if (entry.isDirectory()) return enumerate(resolve(dir, entry.name), path + '/');
    assert.ok(entry.isFile(), 'non-file asset ' + path);
    return [path];
  }).sort();
}

assert.equal(baseline.version, 2);
assert.equal(baseline.status, 'source_compared_candidate_not_commercial_launch_clearance');
assert.equal(digest(readFileSync('tests/scripture/source-lock.json')), baseline.sourceLockSha256,
  'source evidence changed without reviewed asset baseline');
assert.equal(baseline.files.length, 134);
assert.equal(new Set(baseline.files.map((file) => file.path)).size, 134);
assert.deepEqual(enumerate(root), baseline.files.map((file) => file.path).sort(),
  'Bible assets added or removed');
for (const row of baseline.files) {
  assert.match(row.path, /^(web|rv1909)\/[a-z0-9]+\.json$/);
  assert.equal(row.translation, row.path.startsWith('web/') ? 'WEB' : 'RV1909');
  const bytes = readFileSync(resolve(root, row.path));
  assert.equal(bytes.length, row.bytes, row.path + ' byte count');
  assert.equal(digest(bytes), row.sha256, row.path + ' SHA-256 differs from reviewed source');
  const gitBlob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.equal(gitBlob, row.gitBlobSha1, row.path + ' Git blob differs');
  assert.equal(JSON.parse(bytes.toString('utf8')).translation, row.translation, row.path + ' translation');
}
console.log(`Verified ${baseline.files.length} reviewed Scripture assets: SHA-256, Git blob, byte count, translation, and complete file set.`);
