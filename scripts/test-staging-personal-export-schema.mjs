import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildPersonalExportSchema,project,purpose} from './assemble-staging-personal-export.mjs';
import {openHostedFixture,packet,target,sessionId,INPUT} from '../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import {specs} from '../tests/subscriptions/staging-export/personal/synthetic-fixture.mjs';
const candidate=buildPersonalExportSchema();let db;
const settings=`SET LOCAL solapath.staging_project='${project}';SET LOCAL solapath.staging_purpose='${purpose}';`;
before(async()=>{db=await openHostedFixture();await db.exec(target.replaceAll('SET LOCAL','SET')+packet.sql);});
after(async()=>{await db?.close();});
async function rollback(fn){const sentinel=new Error('offline_rollback');try{await db.transaction(async tx=>{await fn(tx);throw sentinel;});}catch(e){if(e!==sentinel)throw e;}}
async function unchanged(){assert.equal((await db.query("select to_regclass('public.bible_notes') t")).rows[0].t,null);assert.equal((await db.query('select count(*)::int n from public.memories')).rows[0].n,1007);}

test('deterministic source-locked DDL creates only 28 reviewed tables and 28 read projections',()=>{
 assert.equal(candidate.sql,buildPersonalExportSchema().sql);assert.equal(candidate.manifest.sqlSha256,createHash('sha256').update(candidate.sql).digest('hex'));
 assert.equal(candidate.tables.length,28);assert.equal(candidate.categories.length,28);
 assert.equal(candidate.manifest.hostedApplied,false);assert.equal(candidate.manifest.fullA17Pass,false);
 assert.match(candidate.sql,/^BEGIN;/);assert.match(candidate.sql,/COMMIT;\n$/);
 assert.doesNotMatch(candidate.sql,/CREATE (?:OR REPLACE )?FUNCTION|CREATE TRIGGER|CREATE EXTENSION|\bINSERT INTO\b|\bDELETE FROM\b|\bUPDATE public\./i);
});
test('any locked source, projection contract or catalog change stops SQL generation',()=>{
 const lock=JSON.parse(readFileSync('tests/subscriptions/staging-export/personal/source-lock.json'));
 for(const file of ['tests/subscriptions/staging-export/personal/source-lock.json',...lock.inputs.map(x=>x.path)])assert.throws(()=>buildPersonalExportSchema({read:p=>readFileSync(p,'utf8')+(p===file?'\n-- changed':'')}));
});
test('local PostgreSQL applies exact read-only column grants while preserving original records',async()=>{
 await rollback(async tx=>{
  await tx.exec(settings+candidate.body);
  for(const [table,spec]of Object.entries(specs)){
   const approved=new Set([spec.owner,spec.key,...Object.keys(spec.fields)]);
   const columns=(await tx.query("select column_name from information_schema.columns where table_schema='public' and table_name=$1",[table])).rows;
   for(const {column_name:column}of columns){const r=(await tx.query("select has_column_privilege('authenticated',$1,$2,'SELECT') allowed,has_column_privilege('anon',$1,$2,'SELECT') anonymous,has_column_privilege('service_role',$1,$2,'SELECT') service",['public.'+table,column])).rows[0];assert.equal(r.allowed,approved.has(column),table+'.'+column);assert.equal(r.anonymous,false);assert.equal(r.service,false);}
  }
 });await unchanged();
});
for(const [name,mutation,reason]of[
 ['wrong project',"SET LOCAL solapath.staging_project='not-staging';",'staging_required'],
 ['wrong purpose',"SET LOCAL solapath.staging_purpose='other';",'staging_required'],
 ['untrusted role','SET LOCAL ROLE authenticated;','staging_required'],
 ['foreign-key drift','ALTER TABLE public.ask_messages DROP CONSTRAINT ask_messages_conversation_id_fkey;','catalog_drift'],
 ['column drift','ALTER TABLE public.memories ADD COLUMN private_note text;','catalog_drift'],
 ['RLS drift','ALTER TABLE public.memories DISABLE ROW LEVEL SECURITY;','catalog_drift'],
 ['grant drift','GRANT SELECT ON public.walks TO anon;','catalog_drift'],
 ['new schema collision','CREATE TABLE public.bible_notes(id uuid);','catalog_drift'],
 ['active session',`INSERT INTO auth.sessions(id,user_id) VALUES('${sessionId('A')}','${INPUT.actorIds.A}');`,'fixture_or_schema_mismatch'],
 ['refresh row','INSERT INTO auth.refresh_tokens(id) VALUES(1);','fixture_or_schema_mismatch'],
 ['non-fixture user',"UPDATE auth.users SET email='not-a-fixture@example.invalid';",'fixture_or_schema_mismatch'],
 ['untrusted schema create','GRANT CREATE ON SCHEMA public TO authenticated;','fixture_or_schema_mismatch'],
 ['helper body drift',"CREATE OR REPLACE FUNCTION private.staging_export_actor() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT NULL::uuid$$;",'helper_drift'],
])test(name+' fails and rolls back without touching fixture rows',async()=>{
 await assert.rejects(rollback(async tx=>{await tx.exec(settings+mutation+candidate.body);}),e=>e.message==='a17_personal_'+reason);
 await unchanged();
});
test('duplicate application is blocked rather than treated as a pass',async()=>{
 await rollback(async tx=>{
  await tx.exec(settings+candidate.body);
  await tx.exec('SAVEPOINT duplicate');
  await assert.rejects(tx.exec(candidate.body),e=>e.message==='a17_personal_catalog_drift');
  await tx.exec('ROLLBACK TO SAVEPOINT duplicate');
 });await unchanged();
});

test('offline review package is private, never overwrites, and does not apply SQL',async()=>{
 const {mkdtempSync,readFileSync:read,statSync,rmSync}=await import('node:fs');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {packagePersonalExport}=await import('./prepare-staging-personal-export.mjs');
 const root=mkdtempSync(join(tmpdir(),'a17-personal-'));try{
  const dir=join(root,'packet');const m=packagePersonalExport(dir);
  assert.equal(read(join(dir,'a17-personal-schema.sql'),'utf8'),candidate.sql);
  assert.equal(statSync(join(dir,'a17-personal-schema.sql')).mode&0o777,0o600);
  assert.equal(m.hostedApplied,false);assert.throws(()=>packagePersonalExport(dir));
  assert.throws(()=>packagePersonalExport('tests/subscriptions/never-write-here'));
  assert.throws(()=>packagePersonalExport('..candidate-is-still-inside-repository'));
  await unchanged();
 }finally{rmSync(root,{recursive:true,force:true});}
});
