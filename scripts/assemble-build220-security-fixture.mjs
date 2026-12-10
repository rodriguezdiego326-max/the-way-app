// Local contained qualification fixture only. Never a hosted migration.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,relative,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {buildBootstrap,sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';

const repositoryRoot=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
const lockPath='tests/security/build220-prerequisite-source.json';
const sha256=value=>createHash('sha256').update(value).digest('hex');
const inside=(root,path)=>{const r=relative(root,path);return r===''||(!r.startsWith('..')&&!isAbsolute(r));};
const publicTables=['church_profiles','church_memberships','church_groups','church_admin_claims','sermons','sermon_notes'];
const privateTables=['church_admin_audit_log','church_group_invites','church_live_provider_config','church_study_delete_audit'];
const templateTables=new Set(['church_profiles','church_memberships','church_groups','sermons','sermon_notes']);
function checkedFile(root,path,record) {
  assert(typeof path==='string' && !isAbsolute(path),'invalid_source_path');
  const absolute=realpathSync(resolve(root,path));
  assert(inside(root,absolute),'source_path_outside_repository');
  if(path.startsWith('supabase/migrations/'))assert(inside(resolve(root,'supabase/migrations'),absolute),'source_path_outside_migrations');
  const bytes=readFileSync(absolute);
  assert(bytes.length===record.bytes && sha256(bytes)===record.sha256,'source_digest_mismatch');
  return bytes;
}
function safeSelection(sql,kind) {
  assert(!/\b(?:net\s*\.|cron\s*\.|vault\s*\.|http_post|http_get|dblink|create\s+trigger|alter\s+default\s+privileges)\b/i.test(sql),'outbound_or_global_effect_forbidden');
  assert(!/\b(?:using|with\s+check)\s*\(\s*true\s*\)/i.test(sql),'allow_all_policy_forbidden');
  assert(!/^\s*(?:insert|update|delete|select|do|begin|commit|rollback)\b/i.test(sql),'data_or_control_statement_forbidden');
  assert(/^(?:create\s+(?:table|index|unique\s+index|policy|or\s+replace\s+function)|alter\s+(?:table|policy)|grant\s|revoke\s)/i.test(sql),'unsupported_statement_kind');
  if(/^create or replace function/i.test(sql))assert(/^create or replace function public\.(?:delete_my_sermon|owner_portal_access)\s*\(/i.test(sql),'function_outside_legacy_scope');
  if(kind==='nested_ddl')assert(/^ALTER TABLE sermons (?:ADD COLUMN user_id uuid|ALTER COLUMN user_id SET NOT NULL|ADD CONSTRAINT sermons_user_id_fkey FOREIGN KEY \(user_id\) REFERENCES auth\.users\(id\) ON DELETE CASCADE);$/i.test(sql),'unsupported_nested_ddl');
}
function renderTemplate(template,table) {
  assert(templateTables.has(table),'template_target_forbidden');
  assert(!/%(?![sI])/g.test(template),'unsupported_format_token');
  return template.replace(/%[sI]/g,token=>token==='%I'?`"${table}"`:table)+';';
}

export function buildLegacyFixture({sourceRoot=repositoryRoot}={}) {
  const root=realpathSync(sourceRoot),lockBytes=readFileSync(resolve(root,lockPath)),lock=JSON.parse(lockBytes);
  assert(lock.schemaVersion===1 && lock.purpose==='legacy_build220_security_fixture','invalid_fixture_lock');
  const baseLock=readFileSync(resolve(root,'tests/subscriptions/staging-bootstrap-source.json'));
  assert(sha256(baseLock)===lock.base.sourceLockSha256,'base_source_lock_changed');
  const base=buildBootstrap({sourceRoot:root});
  assert(sha256(base.sql)===lock.base.prerequisiteSha256,'base_prerequisite_changed');
  const sources=new Map();
  for(const item of lock.sources) {
    assert(!sources.has(item.id) && /^supabase\/migrations\/\d{14}_[a-zA-Z0-9_.-]+\.sql$/.test(item.path),'invalid_source_identity');
    const bytes=checkedFile(root,item.path,item);
    const boundaries=new Map(sqlStatements(bytes.toString()).map(statement=>[`${statement.startByte}:${statement.endByte}`,statement]));
    sources.set(item.id,{record:item,bytes,boundaries});
  }
  const selected=[],ids=new Set();
  for(const item of lock.selections) {
    assert(!ids.has(item.id),'duplicate_selection');ids.add(item.id);
    const source=sources.get(item.source);
    assert(source && Number.isSafeInteger(item.startByte) && Number.isSafeInteger(item.endByte) && item.startByte>=0 && item.endByte>item.startByte && item.endByte<=source.bytes.length,'invalid_selection_bounds');
    const selectedBytes=source.bytes.subarray(item.startByte,item.endByte);
    assert(sha256(selectedBytes)===item.sha256,'selection_digest_mismatch');
    let sql=selectedBytes.toString();
    if(item.kind==='statement')assert(source.boundaries.has(`${item.startByte}:${item.endByte}`),'partial_top_level_statement');
    else {
      assert(['nested_ddl','format_template'].includes(item.kind),'unknown_selection_kind');
      const parent=source.boundaries.get(`${item.parent.startByte}:${item.parent.endByte}`);
      assert(parent && sha256(parent.text)===item.parent.sha256 && item.startByte>parent.startByte && item.endByte<parent.endByte && /^DO\s+\$\$/i.test(parent.text),'invalid_selection_parent');
      if(item.kind==='format_template') {
        assert(/^(?:CREATE POLICY|REVOKE ALL ON|GRANT SELECT, INSERT, UPDATE, DELETE ON) /.test(sql),'unsupported_template');
        if(sql.startsWith('CREATE POLICY')) {
          assert(['sermon_notes','church_memberships'].includes(item.table),'policy_template_target_forbidden');
          assert(item.table!=='church_memberships' || sql.startsWith('CREATE POLICY "select_own_%s"'),'membership_write_policy_outside_scope');
        }
        sql=renderTemplate(sql,item.table);
      }
    }
    assert(sqlStatements(sql).length===1,'selection_must_be_one_statement');
    safeSelection(sql,item.kind);
    selected.push({record:item,sql,sourcePath:source.record.path,emittedSha256:sha256(sql)});
  }
  const originals={};
  for(const [name,item] of Object.entries(lock.originals))originals[name]={...item,content:checkedFile(root,item.path,item)};
  assert(originals.patch && originals.checks && originals.runtime,'original_checks_missing');
  const extension=selected.map(s=>`-- Source selection: ${s.record.id}\n${s.sql}`).join('\n\n');
  const verification=`\nDO $legacy_fixture$\nDECLARE object_name text; has_rows boolean;\nBEGIN\n  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind='r')<>17 THEN RAISE EXCEPTION 'legacy_fixture_table_inventory_mismatch'; END IF;\n  FOREACH object_name IN ARRAY ARRAY[${[...publicTables.map(n=>'public.'+n),...privateTables.map(n=>'private.'+n)].map(n=>"'"+n+"'").join(',')}] LOOP\n    IF to_regclass(object_name) IS NULL THEN RAISE EXCEPTION 'legacy_fixture_relation_missing'; END IF;\n    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s)',object_name) INTO has_rows;\n    IF has_rows THEN RAISE EXCEPTION 'legacy_fixture_seed_rows_forbidden'; END IF;\n  END LOOP;\n  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='sermons' AND column_name='user_id' AND is_nullable='NO') THEN RAISE EXCEPTION 'real_sermon_owner_column_missing'; END IF;\n  IF EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND (n.nspname IN ('public','private') OR t.tgrelid='auth.users'::regclass)) THEN RAISE EXCEPTION 'legacy_fixture_user_trigger_forbidden'; END IF;\n  IF to_regnamespace('billing_candidate') IS NOT NULL THEN RAISE EXCEPTION 'candidate14_outside_legacy_scope'; END IF;\n  IF NOT has_function_privilege('authenticated','public.owner_portal_access()','EXECUTE') OR NOT has_function_privilege('authenticated','public.delete_my_sermon(uuid)','EXECUTE') THEN RAISE EXCEPTION 'actual_function_execute_path_missing'; END IF;\nEND;\n$legacy_fixture$;\n`;
  const sql=base.sql+'\n-- Local-only legacy security prerequisite extension.\n'+extension+'\n'+verification;
  let checkout=null;
  try{checkout={commit:execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(),tree:execFileSync('git',['-C',root,'rev-parse','HEAD^{tree}'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()};}catch{}
  const manifest={schemaVersion:1,purpose:lock.purpose,scope:lock.scope,sourceRevision:lock.sourceRevision,checkout,base:{sourceLockSha256:sha256(baseLock),prerequisiteSha256:sha256(base.sql),sourceFiles:base.manifest.sources.length,statements:base.manifest.statements.length},sourceLock:{path:lockPath,sha256:sha256(lockBytes)},sources:lock.sources,selections:selected.map(({record,sourcePath,emittedSha256})=>({...record,sourcePath,emittedSha256})),originals:Object.fromEntries(Object.entries(originals).map(([name,{content,...item}])=>[name,item])),assembled:{file:'prerequisite.sql',bytes:Buffer.byteLength(sql),sha256:sha256(sql)},application:'contained_local_psql_only_never_a_hosted_migration'};
  return {sql,manifest,originals,lockBytes,baseManifest:base.manifest,baseLockBytes:baseLock};
}
export function writeLegacyFixture(destination) {
  assert(isAbsolute(destination),'explicit_absolute_output_directory_required');
  destination=resolve(destination);
  assert(!inside(repositoryRoot,destination),'output_must_be_outside_repository');
  const built=buildLegacyFixture();
  mkdirSync(destination,{recursive:true});
  assert(!inside(repositoryRoot,realpathSync(destination)),'output_must_be_outside_repository');
  const outputs={'prerequisite.sql':built.sql,'manifest.json':JSON.stringify(built.manifest,null,2)+'\n','source-lock.json':built.lockBytes,'foundation-source-lock.json':built.baseLockBytes,'foundation-manifest.json':JSON.stringify(built.baseManifest,null,2)+'\n','patch.sql':built.originals.patch.content,'checks.sql':built.originals.checks.content,'runtime-checks.sql':built.originals.runtime.content};
  for(const file of Object.keys(outputs))assert(!existsSync(resolve(destination,file)),'output_already_exists');
  for(const [file,bytes]of Object.entries(outputs))writeFileSync(resolve(destination,file),bytes,{flag:'wx'});
  return built.manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const [destination,...extra]=process.argv.slice(2);
  assert(destination && extra.length===0,'usage_explicit_output_directory');
  const result=writeLegacyFixture(destination);
  console.log(`Assembled local Build220 fixture: 17 real tables, ${result.selections.length} pinned extension selections, SHA256 ${result.assembled.sha256}`);
}
