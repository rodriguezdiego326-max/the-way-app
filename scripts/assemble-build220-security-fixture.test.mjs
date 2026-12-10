import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {buildLegacyFixture,writeLegacyFixture} from './assemble-build220-security-fixture.mjs';
import {sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';
const repository=fileURLToPath(new URL('..',import.meta.url));
const sha256=value=>createHash('sha256').update(value).digest('hex');
const lockFile='tests/security/build220-prerequisite-source.json';
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'solapath-legacy-source-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const lock=JSON.parse(readFileSync(join(repository,lockFile))),base=JSON.parse(readFileSync(join(repository,'tests/subscriptions/staging-bootstrap-source.json')));
  const paths=new Set([lockFile,'tests/subscriptions/staging-bootstrap-source.json',...base.sources.map(s=>s.path),...lock.sources.map(s=>s.path),...Object.values(lock.originals).map(s=>s.path)]);
  for(const path of paths){mkdirSync(dirname(join(root,path)),{recursive:true});cpSync(join(repository,path),join(root,path));}
  return {root,lock,save:()=>writeFileSync(join(root,lockFile),JSON.stringify(lock,null,2)+'\n')};
}
test('legacy fixture is deterministic and preserves the exact original patch and assertions',t=>{
  const {root,lock}=fixture(t),a=buildLegacyFixture({sourceRoot:root}),b=buildLegacyFixture({sourceRoot:root});
  assert.equal(a.sql,b.sql);assert.deepEqual(a.manifest,b.manifest);
  assert.equal(a.manifest.selections.length,60);
  assert.equal(a.manifest.base.prerequisiteSha256,'7204e87872adddbcc9e8b1db508f9e5dc2689ba04ff456703f215b3fffc50f3a');
  for(const name of ['patch','checks'])assert(a.originals[name].content.equals(readFileSync(join(repository,lock.originals[name].path))));
  assert.match(a.sql,/CREATE TABLE IF NOT EXISTS private\.church_admin_audit_log/);
  assert.match(a.sql,/CREATE OR REPLACE FUNCTION public\.delete_my_sermon/);
  assert.match(a.sql,/real_sermon_owner_column_missing/);
  assert(!a.sql.includes('SELECT id INTO auth_uid FROM auth.users LIMIT 1'));
});
test('rejects complete source drift before assembly',t=>{
  const {root,lock}=fixture(t),path=join(root,lock.sources[0].path);
  writeFileSync(path,readFileSync(path)+'\n-- drift\n');
  assert.throws(()=>buildLegacyFixture({sourceRoot:root}),/source_digest_mismatch/);
});
test('rejects changed original security assertions instead of silently qualifying a weakened suite',t=>{
  const {root,lock}=fixture(t),path=join(root,lock.originals.checks.path);
  writeFileSync(path,'SELECT 1;\n');
  assert.throws(()=>buildLegacyFixture({sourceRoot:root}),/source_digest_mismatch/);
});
test('rejects replay of the pinned entire multi-table ownership/backfill DO',t=>{
  const f=fixture(t),item=f.lock.selections.find(s=>s.kind==='nested_ddl');
  Object.assign(item,{kind:'statement',startByte:item.parent.startByte,endByte:item.parent.endByte,sha256:item.parent.sha256});
  delete item.parent;f.save();
  assert.throws(()=>buildLegacyFixture({sourceRoot:f.root}),/data_or_control_statement_forbidden/);
});
test('rejects incomplete nested DDL even if its slice digest is updated',t=>{
  const f=fixture(t),item=f.lock.selections.find(s=>s.kind==='nested_ddl'),source=f.lock.sources.find(s=>s.id===item.source),bytes=readFileSync(join(f.root,source.path));
  item.endByte--;item.sha256=sha256(bytes.subarray(item.startByte,item.endByte));f.save();
  assert.throws(()=>buildLegacyFixture({sourceRoot:f.root}),/incomplete_sql_statement/);
});
test('format rendering cannot target the already qualified family foundation',t=>{
  const f=fixture(t),item=f.lock.selections.find(s=>s.kind==='format_template' && s.identity.startsWith('GRANT'));
  item.table='family_account_memberships';f.save();
  assert.throws(()=>buildLegacyFixture({sourceRoot:f.root}),/template_target_forbidden/);
});
test('rejects an exactly source-pinned historical allow-all church policy',t=>{
  const f=fixture(t),source=f.lock.sources.find(s=>s.id==='church_core'),bytes=readFileSync(join(f.root,source.path));
  const policy=sqlStatements(bytes.toString()).find(s=>s.text.startsWith('CREATE POLICY "anon_select_church_profiles"'));
  Object.assign(f.lock.selections[0],{startByte:policy.startByte,endByte:policy.endByte,sha256:sha256(policy.text)});f.save();
  assert.throws(()=>buildLegacyFixture({sourceRoot:f.root}),/allow_all_policy_forbidden/);
});
test('source symlink cannot escape the repository source boundary',t=>{
  const f=fixture(t),path=join(f.root,f.lock.sources[0].path),outside=mkdtempSync(join(tmpdir(),'solapath-legacy-outside-'));
  t.after(()=>rmSync(outside,{recursive:true,force:true}));
  const target=join(outside,'source.sql');cpSync(path,target);rmSync(path);symlinkSync(target,path);
  assert.throws(()=>buildLegacyFixture({sourceRoot:f.root}),/source_path_outside_repository/);
});
test('output requires an external absolute directory and never overwrites evidence',t=>{
  const output=mkdtempSync(join(tmpdir(),'solapath-legacy-output-'));t.after(()=>rmSync(output,{recursive:true,force:true}));
  assert.throws(()=>writeLegacyFixture('relative-output'),/explicit_absolute_output/);
  assert.throws(()=>writeLegacyFixture(join(repository,'tests/security/output')),/output_must_be_outside/);
  writeLegacyFixture(output);
  assert.throws(()=>writeLegacyFixture(output),/output_already_exists/);
});
