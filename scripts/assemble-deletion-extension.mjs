// Offline, bounded extension for the empty Stage A database only. Apply atomically.
// Historical migrations are source material, never replayed. No network or database client.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const sha = x => createHash('sha256').update(x).digest('hex');
const manifestHash = 'd04562391b9c632f2ab7d5d7f1f63294768e84cd2533d139c780d032eb3e5923';
const translation = 'church_live_translation_settings';
const base = ['profiles','family_profiles','family_account_memberships'];
const callers = 'PUBLIC, anon, authenticated, service_role';
const roles = "array['anon','authenticated','service_role']";
const asArray = names => `array['${names.join("','")}']::text[]`;

// Only DDL from these pinned DO bodies. In particular, never execute the old
// first-user lookup, UPDATE backfills, swallowed exceptions or policy operations.
function ddlFromBlock(file, statement) {
  const amounts = {
    20260824175753: 66, 20260830233455: 1, 20260831042336: 1, 20261025052429: 1,
    20261104054856: 3, 20261115054442: 1, 20261116074613: 2, 20261116164947: 2,
  };
  const prefix = file.slice(0, 14);
  const edits = statement.match(/\bALTER TABLE [^;]+;/gi) ?? [];
  assert.equal(edits.length, amounts[prefix], 'unreviewed conditional DDL');
  if (prefix === '20260824175753') {
    const owners = new Set(edits.map(s => s.split(' ')[2]));
    assert.equal(owners.size, 22);
    assert.equal(edits.filter(s => s.endsWith('REFERENCES auth.users(id) ON DELETE CASCADE;')).length, 22);
  }
  // In this empty schema the verification-status constraint was never created.
  if (prefix === '20261116164947') return [edits[1]];
  return edits;
}

export function buildDeletionExtension({withTranslation = false, read = path => readFileSync(resolve(root,path),'utf8')} = {}) {
  const lock = read('tests/subscriptions/deletion-extension-source.json');
  assert.equal(sha(lock),manifestHash,'deletion manifest drift');
  const {tables,sources} = JSON.parse(lock);
  assert.equal(tables.length,58);
  if (withTranslation) tables.push(translation);
  const created = [], ddl = [];
  let rpc;
  for (const [file, hash, selected] of sources) {
    assert.match(file,/^\d{14}_[a-zA-Z0-9_.-]+\.sql$/);
    const source = read('supabase/migrations/' + file);
    assert.equal(sha(source),hash,'migration drift ' + file);
    const parsed = sqlStatements(source);
    for (const index of selected) {
      const s = parsed[index].text;
      if (file.startsWith('20261118224500_') && !withTranslation) continue;
      if (/^CREATE OR REPLACE FUNCTION public\.delete_account_data\(/i.test(s)) {
        assert.equal(rpc,undefined);
        rpc = s;
        continue;
      }
      for (const part of /^DO\s/i.test(s) ? ddlFromBlock(file,s) : [s]) {
        const found = /^(CREATE TABLE (?:IF NOT EXISTS )?|ALTER TABLE |CREATE UNIQUE INDEX IF NOT EXISTS \w+ ON )(?:public\.)?(\w+)/i.exec(part.replace(/\s+/g,' '));
        assert.ok(found && tables.includes(found[2]),'unexpected DDL target ' + part.slice(0,60));
        if (/^create table/i.test(part)) created.push(found[2]);
        ddl.push(part);
      }
    }
  }
  assert.deepEqual(created.sort(),tables.sort());
  const refs = new Set([...rpc.matchAll(/public\.(\w+)/g)].map(m => m[1]));
  refs.delete('delete_account_data');
  assert.equal(refs.size,59);
  assert.deepEqual([...refs].sort(),[...base,...tables.filter(t=>!['church_groups','circles',translation].includes(t))].sort());
  if (withTranslation) {
    const patch = read('tests/subscriptions/deletion-translation-attribution.sql');
    assert.equal(sha(patch),'a69a434ed70209aa5112345d8b15de0b65849b663d07a51d7cbf5a33e1d2a441','attribution patch drift');
    for (const {text} of sqlStatements(patch)) {
      assert.match(text,/^alter table public\.church_live_translation_settings\s/i);
      ddl.push(text);
    }
  }
  const qualified = tables.map(t=>'public.'+t).join(', ');
  const sql = `-- Empty isolated Stage A only. Use a single transaction.
SET LOCAL search_path = public, extensions, pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '45s';
SET LOCAL solapath.stage_a_extension = 'isolated-deletion';
DO $pre$
BEGIN
  IF current_setting('solapath.stage_a_extension',true) IS DISTINCT FROM 'isolated-deletion'
    OR EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM auth.sessions)
    OR EXISTS (SELECT FROM public.profiles) OR EXISTS (SELECT FROM public.family_profiles)
    OR EXISTS (SELECT FROM private.app_admins)
    OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled) <> 1
    OR to_regclass('cron.job') IS NOT NULL
    OR EXISTS (SELECT FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN ('auth.users'::regclass,'public.profiles'::regclass))
    OR EXISTS (SELECT FROM unnest(${roles}) r WHERE has_schema_privilege(r,'public','CREATE'))
  THEN RAISE EXCEPTION 'deletion extension needs empty staging, controls off and trusted schema'; END IF;
  IF EXISTS (SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='delete_account_data')
    OR EXISTS (SELECT FROM unnest(${asArray(tables)}) n WHERE to_regclass('public.'||n) IS NOT NULL)
  THEN RAISE EXCEPTION 'refusing to overwrite existing deletion objects'; END IF;
END $pre$;

${ddl.join('\n')}
${tables.map(t => 'ALTER TABLE public.'+t+' ENABLE ROW LEVEL SECURITY;').join('\n')}
REVOKE ALL ON TABLE ${qualified} FROM ${callers};
REVOKE ALL ON SEQUENCE public.account_deletion_audit_id_seq FROM ${callers};
-- Cover single-column references not already leading an index so profile
-- deletion and its cascades do not require a scan of each dependent table.
DO $indexes$
DECLARE ref record;
BEGIN
  FOR ref IN
    SELECT DISTINCT c.relname,a.attname FROM pg_constraint f
    JOIN pg_class c ON c.oid=f.conrelid
    JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=f.conkey[1]
    WHERE f.contype='f' AND cardinality(f.conkey)=1 AND c.relnamespace='public'::regnamespace
      AND c.relname=ANY(${asArray(tables)}) AND NOT EXISTS
      (SELECT FROM pg_index i WHERE i.indrelid=c.oid AND i.indisvalid
       AND i.indpred IS NULL AND i.indkey[0]=a.attnum)
  LOOP
    EXECUTE format('CREATE INDEX ON public.%I (%I)', ref.relname, ref.attname);
  END LOOP;
END $indexes$;
${rpc}
REVOKE ALL ON FUNCTION public.delete_account_data(uuid,text) FROM ${callers};
GRANT EXECUTE ON FUNCTION public.delete_account_data(uuid,text) TO service_role;

DO $post$
DECLARE f regprocedure := 'public.delete_account_data(uuid,text)'::regprocedure;
BEGIN
  IF (SELECT count(*) FROM pg_class c WHERE c.relnamespace='public'::regnamespace
      AND c.relname=ANY(${asArray(tables)}) AND c.relkind='r' AND c.relrowsecurity
      AND NOT EXISTS (SELECT FROM pg_policy WHERE polrelid=c.oid)
      AND NOT EXISTS (SELECT FROM pg_trigger WHERE tgrelid=c.oid AND NOT tgisinternal)
      AND NOT EXISTS (SELECT FROM unnest(${roles}) r
        WHERE has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) <> ${tables.length}
    OR EXISTS (SELECT FROM unnest(${roles}) r WHERE has_sequence_privilege(r,'public.account_deletion_audit_id_seq','USAGE,SELECT,UPDATE'))
    OR has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('authenticated',f,'EXECUTE')
    OR NOT has_function_privilege('service_role',f,'EXECUTE')
  THEN RAISE EXCEPTION 'deletion isolation mismatch'; END IF;
END $post$;
`;
  return {sql, tables, sha256:sha(sql), rpcSha256:sha(rpc), sourceFiles:sources.length};
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const file = process.argv[2];
  assert.ok(process.argv.length === 3 && isAbsolute(file) && /^\d{14}_subscription_deletion_dependencies\.sql$/.test(file.split('/').at(-1)));
  const outside = relative(realpathSync(root),realpathSync(dirname(file)));
  assert.ok(outside === '..' || outside.startsWith('../'),'use an external CLI packaging directory');
  const result = buildDeletionExtension({withTranslation:true});
  assert.equal(realpathSync(file),file);
  assert.equal(readFileSync(file,'utf8').trim(),'', 'expected blank supabase migration new file');
  writeFileSync(file,result.sql);
  console.log('Deletion tables',result.tables.length,'SHA-256',result.sha256,'RPC',result.rpcSha256);
}
