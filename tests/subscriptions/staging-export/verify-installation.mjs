// Compare independently observed schema metadata. This does not qualify Auth,
// real-session RLS behavior, hosted exports or device delivery.
import assert from 'node:assert/strict';

export function compareInstallation(local, hosted) {
  assert.match(local.version, /^19\./, 'unreviewed local engine');
  assert.match(hosted.version, /^17\./, 'unreviewed hosted engine');
  assert.equal(local.catalog.tables.length, 43);
  // The pinned inventory query orders FK entries by source column only. A
  // column in two FKs can appear in either tie order; preserve every full tuple.
  const canonical = tables => tables.map(t => ({...t, foreign_keys: [...t.foreign_keys].sort((a, b) => {
    const key = k => [k.column, k.target_schema, k.target_table, k.target_column].join('\0');
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
  })}));
  // Includes every column's attnotnull value, independently of pg_constraint.
  assert.deepEqual(canonical(local.catalog.tables), canonical(hosted.catalog.tables), 'catalog drift');
  assert.equal(Object.keys(local.inspection.counts).length, 19);
  assert.deepEqual(local.inspection.counts, hosted.inspection.counts, 'record count drift');
  assert.ok(Object.values(hosted.inspection.counts).every(n => n === 0));
  assert.equal(local.inspection.unindexed_new_foreign_keys, null);
  assert.equal(hosted.inspection.unindexed_new_foreign_keys, null);
  const namedNotNull = local.inspection.constraints.filter(c => c.definition.startsWith('NOT NULL '));
  const required = local.catalog.tables.filter(t => t.schema === 'public' && Object.hasOwn(local.inspection.counts, t.table))
    .flatMap(t => t.columns.filter(c => !c.nullable).map(c => t.table + '.' + c.name)).sort();
  // PG18+ stores these in pg_constraint; PG17 uses attnotnull alone. Normalize
  // only these entries, and require complete one-to-one agreement first.
  assert.deepEqual(namedNotNull.map(c => c.table + '.' + c.definition.slice(9)).sort(), required,
    'named NOT NULL metadata disagrees with column nullability');
  assert.deepEqual(local.inspection.constraints.filter(c => !c.definition.startsWith('NOT NULL ')),
    hosted.inspection.constraints, 'constraint drift');
  assert.deepEqual(local.inspection.indexes, hosted.inspection.indexes, 'index drift');
  return {status: 'INSTALLED_METADATA_MATCH', relations: 43, newTables: 19,
    constraintsCompared: hosted.inspection.constraints.length, indexesCompared: hosted.inspection.indexes.length,
    namedNotNullMetadataNormalized: namedNotNull.length, columnNullabilityCompared: true, foreignKeyTieOrderCanonicalized: true,
    localPostgres: local.version, hostedPostgres: hosted.version, exactEngineParity: false,
    genuineHostedQualification: false, fullA17Pass: false};
}
