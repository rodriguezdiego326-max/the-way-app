// Declarative, synthetic application data only. No provider, Auth or network writes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
export const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
export const PROJECT = 'axlfbhiedcrefyffmfvs';
export const ORIGIN = 'https://' + PROJECT + '.supabase.co';
export const FIXTURE = 'a17-hosted-listed-v1';
export const LABELS = ['A', 'B', 'C'];
export const EMAILS = Object.fromEntries(LABELS.map(a => [a, `solapath-qualification-v2-a17-${a.toLowerCase()}@example.invalid`]));
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const SHA = /^[0-9a-f]{40}$/;
export const read = p => readFileSync(ROOT + '/' + p, 'utf8');
export const hash = x => createHash('sha256').update(x).digest('hex');
export const specs = JSON.parse(read('tests/subscriptions/staging-export/hosted/row-specs.json'));
export const TABLES = Object.keys(specs).filter(t => specs[t].exportKeys.length);
export const exact = (v, keys) => v !== null && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
export function requireThat(ok, code = 'configuration_invalid') { if (!ok) throw Object.assign(Error('a17_blocked'), {code}); }
export function sourceIdentity() {
  return Object.fromEntries(['src/lib/dataExport.ts', 'src/lib/dataExportSanitizer.ts', 'src/lib/dataExportPersonal.ts',
    'tests/subscriptions/staging-export/hosted/row-specs.json'].map(p => [p, hash(read(p))]));
}
export function buildFixture(input) {
  requireThat(exact(input, ['projectRef', 'actorIds', 'nonce']) && input.projectRef === PROJECT);
  requireThat(exact(input.actorIds, LABELS) && LABELS.every(a => UUID.test(input.actorIds[a])) &&
    new Set(Object.values(input.actorIds)).size === 3 && /^[a-f0-9]{32}$/.test(input.nonce));
  const recordId = (table, label, index = 0) => {
    const h = hash(FIXTURE + ':' + input.nonce + ':' + table + ':' + label + ':' + index);
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-8' + h.slice(17, 20) + '-' + h.slice(20, 32);
  };
  const raw = Object.fromEntries(Object.keys(specs).map(t => [t, []]));
  raw.family_account_memberships = [];
  const expected = {}, perActor = {};
  for (const label of LABELS) {
    const records = perActor[label] = {}, rows = expected[label] = {};
    for (const [table, spec] of Object.entries(specs)) {
      const category = table === 'profiles' ? 'profile' : table;
      if (spec.exportKeys.length) rows[category] = [];
      records[table] = [];
      if (label === 'C' && table.startsWith('family_')) continue;
      for (let index = 0; index < (label === 'A' && table === 'memories' ? 1005 : 1); index++) {
        const expand = v => {
          if (Array.isArray(v)) return v.map(expand);
          if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expand(x)]));
          if (typeof v !== 'string') return v;
          if (v === '$actor') return input.actorIds[label];
          if (v === '$id') return recordId(table, label, index);
          if (v === '$language') return label === 'B' ? 'es' : 'en';
          if (/^\$[a-z_]+$/.test(v)) { requireThat(Object.hasOwn(specs, v.slice(1))); return recordId(v.slice(1), label); }
          return v.replaceAll('$label', label).replaceAll('$index', String(index));
        };
        const row = expand(spec.seed);
        raw[table].push(row); records[table].push(row);
        // Independently declared keys and nested projections, never the production sanitizer.
        if (spec.exportKeys.length) rows[category].push({...Object.fromEntries(spec.exportKeys.map(k => {
          requireThat(Object.hasOwn(row, k)); return [k, row[k]];
        })), ...expand(spec.exportOverrides ?? {})});
      }
    }
    for (const [table, records] of Object.entries(rows)) if (table !== 'profile') records.sort((a, b) => a.id < b.id ? -1 : 1);
    raw.family_account_memberships.push({id: recordId('family_account_memberships', label),
      family_profile_id: recordId('family_profiles', label === 'C' ? 'A' : label), profile_id: input.actorIds[label],
      role: label === 'C' ? 'ADULT' : 'OWNER', joined_at: '2026-12-11T12:00:00+00:00'});
  }
  assert.deepEqual(Object.values(expected).map(r => Object.values(r).reduce((n, t) => n + t.length, 0)), [1024, 20, 16]);
  return {raw, expected, perActor, recordId};
}
