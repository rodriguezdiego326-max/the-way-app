// Offline review package only. Never execute the SQL or deploy a handler.
// Keep the historical database assembly and ordered later overlays separate.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const target = process.argv[2];
if (process.argv.length !== 3 || !target || !isAbsolute(target)) throw Error('explicit_absolute_output_directory_required');
const dest = join(realpathSync(dirname(resolve(target))), basename(resolve(target)));
const rel = relative(root, dest);
if (rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))) throw Error('output_must_be_outside_repository');
// No replacement of an existing file, directory or symlink.
mkdirSync(dest, { recursive: false });
const sha = value => createHash('sha256').update(value).digest('hex');
const read = path => readFileSync(join(root, path));
const record = (path, bytes) => ({ path, bytes: bytes.length, sha256: sha(bytes) });
const run = (script, out) => execFileSync(process.execPath, [join(root, 'scripts', script), out], { cwd: root, stdio: 'inherit' });
const hostDir = join(dest, 'host');
const databaseDir = join(dest, 'database-baseline');
run('assemble-subscription-release-host.mjs', hostDir);
run('assemble-subscription-release-db.mjs', databaseDir);
const baseline = readFileSync(join(databaseDir, 'candidate.sql'));
const baselineManifest = JSON.parse(readFileSync(join(databaseDir, 'manifest.json'), 'utf8'));
if (baselineManifest.status !== 'isolated_candidate_not_approved_for_deployment' || baselineManifest.assembled.sha256 !== sha(baseline)) throw Error('unexpected_baseline_manifest');

const overlayDir = join(dest, 'database-ask-overlays');
mkdirSync(overlayDir);
const overlays = ['ask-session.sql', 'ask-allowance.sql'].map((name, i) => {
  const path = 'tests/subscriptions/release-host/' + name;
  const bytes = read(path);
  const output = 'database-ask-overlays/' + String(i + 1).padStart(2, '0') + '-' + name;
  writeFileSync(join(dest, output), bytes, { flag: 'wx' });
  return { source: path, ...record(output, bytes), text: bytes.toString('utf8') };
});
if (!/revoke all on function billing_candidate\.reserve_ask\(uuid,boolean,boolean,boolean\),\s*public\.billing_reserve_ask\(uuid,boolean,boolean,boolean\) from public,anon,authenticated,service_role;/i.test(overlays[0].text)) throw Error('unbound_reservation_grant_not_closed');

const allSql = [baseline.toString('utf8'), ...overlays.map(o => o.text)].join('\n');
const definitions = new Map();
for (const m of allSql.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+public\.(billing_[a-z0-9_]+)\s*\([^]*?\bas\s+(\$[a-z_]*\$)([^]*?)\2\s*;/gi)) {
  if (definitions.has(m[1])) throw Error('duplicate_public_billing_definition:' + m[1]);
  definitions.set(m[1], sha(m[3]));
}
const baselineNames = new Set([...baseline.toString('utf8').matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+public\.(billing_[a-z0-9_]+)\s*\(/gi)].map(m => m[1]));
const modules = readdirSync(hostDir).sort();
if (!modules.length || modules.some(name => !/^[a-zA-Z0-9-]+\.ts$/.test(name))) throw Error('unexpected_host_module');
const adapter = readFileSync(join(hostDir, 'index.ts'), 'utf8');
const gate = readFileSync(join(hostDir, 'deployment-gate.ts'), 'utf8');
if (!adapter.includes("environment:'Production'") || !adapter.includes("SOLAPATH_PRODUCTION_BILLING_ENABLED") || !adapter.includes("SOLAPATH_BILLING_RELEASE_APPROVED") || !adapter.includes("SOLAPATH_BILLING_EXPECTED_PROJECT_URL") || !adapter.includes("SOLAPATH_NEW_PURCHASES_ENABLED") || !gate.includes('actual!==expected') || !gate.includes('await readDbGate()===true')) throw Error('reviewed_production_gate_contract_changed');
const external = new Set();
const required = new Set(['billing_reserve_session_ask', 'billing_session_ask_allowance']);
const hostRecords = modules.map(name => {
  const bytes = readFileSync(join(hostDir, name));
  const text = bytes.toString('utf8');
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*)['"]([^'"]+)['"]/g)) {
    if (m[1].startsWith('.')) {
      if (!m[1].startsWith('./') || !modules.includes(m[1].slice(2))) throw Error('unresolved_import:' + name + ':' + m[1]);
    } else external.add(m[1]);
  }
  for (const m of text.matchAll(/\b(?:rpc|commit)\(\s*['"](billing_[a-z0-9_]+)['"]/g)) required.add(m[1]);
  return record('host/' + name, bytes);
});
const allowedImports = ['node:buffer', 'node:crypto', 'npm:@apple/app-store-server-library@3.1.0', 'npm:@supabase/supabase-js@2.57.4'];
if (JSON.stringify([...external].sort()) !== JSON.stringify(allowedImports)) throw Error('unexpected_external_import');
const routines = [...required].sort().map(routine => {
  if (!definitions.has(routine)) throw Error('missing_adapter_or_ask_routine:' + routine);
  return { routine, bodySha256: definitions.get(routine), suppliedBy: baselineNames.has(routine) ? 'database-baseline' : 'database-ask-overlays' };
});
const expectedOverlays = ['billing_reserve_session_ask', 'billing_session_ask_allowance'];
if (JSON.stringify(routines.filter(r => r.suppliedBy === 'database-ask-overlays').map(r => r.routine)) !== JSON.stringify(expectedOverlays)) throw Error('unexpected_ask_overlay_graph');
const result = {
  format: 1, status: 'offline_review_only_not_approved_for_deployment', productionReleaseApproved: false,
  hostModules: hostRecords, externalImports: [...external].sort(),
  databaseBaseline: { path: 'database-baseline/candidate.sql', sha256: sha(baseline), modules: baselineManifest.modules },
  orderedAskOverlays: overlays.map(({ text, ...rest }) => rest),
  expectedRoutines: routines, prerequisites: ['existing private.app_admins', 'existing public.resolve_complimentary_access(uuid,uuid,text)', 'exact reviewed schema and independent permissions readback'],
  deploymentNotes: ['Do not concatenate or replay this baseline into an existing service.', 'Verify current schema, function bodies, privileges, triggers and data preservation first; use separately reviewed migrations.', 'Keep database release, checkout, Ask allowance and production host flags disabled. No Sandbox receipts may enable Production entitlements.'],
};
writeFileSync(join(dest, 'consolidated-review-manifest.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log('Consolidated OFFLINE review:', hostRecords.length, 'host modules;', baselineManifest.modules.length, 'baseline SQL modules;', overlays.length, 'ordered Ask overlays;', routines.length, 'required routines. No deploy or SQL executed.');
