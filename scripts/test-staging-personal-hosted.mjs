import{test,before,after}from'node:test';import assert from'node:assert/strict';
import{buildPersonalHostedPacket}from'./prepare-staging-personal-hosted.mjs';
import{existingFixture,INPUT,record,captureBaseline}from'../tests/subscriptions/staging-export/personal/hosted-offline-fixture.mjs';
import{startSyntheticSession,usePersonalSqlAdapter}from'../tests/subscriptions/staging-export/personal/sql-fixture.mjs';
import{loadExporter}from'../tests/subscriptions/data-export-fixture.mjs';
import{sessionId}from'../tests/subscriptions/staging-export/hosted/offline-fixture.mjs';
import{personalExpectation,verifyPersonalExportFile}from'./check-staging-personal-export-file.mjs';
let db,baseline,p;const commit='b'.repeat(40);
before(async()=>{({db,baseline}=await existingFixture());p=buildPersonalHostedPacket(INPUT,baseline,commit,{record});});after(async()=>await db?.close());
async function rollback(fn){const sentinel=new Error('test_rollback');try{await db.transaction(async tx=>{await fn(tx);throw sentinel;});}catch(e){if(e!==sentinel)throw e;}}

test('deterministic atomic package retains 1072 rows and adds only 80 synthetic rows without Auth or old-table writes',()=>{
 assert.equal(p.sql,buildPersonalHostedPacket(INPUT,baseline,commit,{record}).sql);assert.ok(Buffer.byteLength(p.sql)<950000);
 assert.equal(p.manifest.totalRows,1152);assert.equal(p.manifest.fullA17Pass,false);assert.equal(p.manifest.authWrites,false);
 assert.doesNotMatch(p.sql,/(?:INSERT INTO|UPDATE|DELETE FROM) auth\.|\bDELETE FROM\b|\bUPDATE public\.|INSERT INTO public\.(?:profiles|memories|walks)\b/i);
 assert.equal((p.sql.match(/INSERT INTO public\./g)??[]).length,27);assert.match(p.sql,/^BEGIN;/);assert.match(p.sql,/COMMIT;\n$/);
});
test('each real v3 collector matches the independent expected values after local PostgreSQL applies the exact packet',async()=>{
 await rollback(async tx=>{
  await tx.exec(p.body);
  for(const a of ['A','B','C']){
   await startSyntheticSession(tx,a);usePersonalSqlAdapter({transaction:async fn=>{await tx.exec('SAVEPOINT actor_read');try{return await fn(tx);}finally{await tx.exec('ROLLBACK TO SAVEPOINT actor_read; RELEASE SAVEPOINT actor_read');}}},a);const {exportPersonalAccountData}=await loadExporter();
   const result=await exportPersonalAccountData(INPUT.actorIds[a]);const receipt=verifyPersonalExportFile(JSON.stringify(result,null,2),personalExpectation(p,a));
   assert.equal(receipt.rows,p.manifest.counts[a]);assert.equal(receipt.fullA17Pass,false);
   await tx.query('DELETE FROM auth.sessions WHERE id=$1',[sessionId(a)]);
  }
  await tx.exec(p.verifyBody);
  const after=await captureBaseline(tx);assert.deepEqual(after.fingerprints,baseline.fingerprints);assert.deepEqual(after.walks,baseline.walks);
 });
});
for(const [name,mutation,reason]of[
 ['original value',"UPDATE public.memories SET content='changed' WHERE id=(SELECT id FROM public.memories LIMIT 1)",'original_fixture_changed'],
 ['never-signed-in assertion',"UPDATE auth.users SET last_sign_in_at=NULL",'existing_provider_users_required'],
 ['new active session',`INSERT INTO auth.sessions(id,user_id) VALUES('${sessionId('A')}','${INPUT.actorIds.A}')`,'existing_provider_users_required'],
 ['wrong actor email',"UPDATE auth.users SET email='not-fixture@example.invalid'",'existing_provider_users_required'],
])test(name+' blocks the whole extension without changing the original fixture',async()=>{
 await assert.rejects(rollback(async tx=>{await tx.exec(mutation+';');await tx.exec(p.body);}),e=>e.message==='a17_v3_'+reason);
 assert.equal((await db.query("select to_regclass('public.bible_notes') t")).rows[0].t,null);assert.deepEqual((await captureBaseline(db)).fingerprints,baseline.fingerprints);
});
for(const [name,mutation]of[
 ['new record',"UPDATE public.bible_notes SET content='tampered'"],
 ['extra column permission','GRANT SELECT(actor_label) ON public.activity_notifications TO authenticated'],
 ['removed RLS','ALTER TABLE public.bible_notes DISABLE ROW LEVEL SECURITY'],
 ['privileged dependency row',"INSERT INTO public.circles(id,name,owner_profile_id) VALUES('99999999-0000-4000-8000-000000000001','extra','10000000-0000-4000-8000-000000000001')"],
])test('independent verification rejects '+name,async()=>{
 await rollback(async tx=>{await tx.exec(p.body);await tx.exec('SAVEPOINT drift');await tx.exec(mutation+';');await assert.rejects(tx.exec(p.verifyBody),/a17_/);await tx.exec('ROLLBACK TO SAVEPOINT drift');});
});
test('repeat installation fails instead of silently reseeding',async()=>{
 await rollback(async tx=>{await tx.exec(p.body);await tx.exec('SAVEPOINT repeat');await assert.rejects(tx.exec(p.body),/a17_personal_catalog_drift/);await tx.exec('ROLLBACK TO SAVEPOINT repeat');});
});
test('invalid provenance, baseline hashes and identities block generation',()=>{
 for(const patch of [{...baseline,fingerprints:baseline.fingerprints.slice(1)},{...baseline,walks:{...baseline.walks,A:{...baseline.walks.A,status:'complete'}}}])assert.throws(()=>buildPersonalHostedPacket(INPUT,patch,commit,{record}));
 assert.throws(()=>buildPersonalHostedPacket({...INPUT,nonce:'f'.repeat(32)},baseline,commit,{record}));
});
