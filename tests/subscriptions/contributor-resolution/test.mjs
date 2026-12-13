import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A=uid(1), B=uid(2), R=uid(3), S=uid(4), E=uid(5);
async function fixture() {
 const db=new PGlite();
 await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 GRANT USAGE ON SCHEMA auth TO authenticated;
 ${await readFile(new URL('./candidate.sql',import.meta.url),'utf8')}`);
 await db.query('INSERT INTO contributor_candidate.accounts VALUES ($1),($2)',[A,B]);
 await db.query('INSERT INTO contributor_candidate.reviewers VALUES ($1,true)',[R]);
 await db.query("INSERT INTO contributor_candidate.source_records VALUES ('sources',$1,$2,null)",[S,{licensed_body:'SECRET BODY',license_notes:'SECRET NOTES',reviewer:'SECRET PEER'}]);
 const fp=(await db.query("SELECT sha256(convert_to(body::text,'UTF8')) AS fp FROM contributor_candidate.source_records")).rows[0].fp;
 await db.query("INSERT INTO contributor_candidate.evidence VALUES ($1,$2,'sources',$3,$4,$5,'contributed','2026-01-01',null)",[E,A,S,fp,R]);
 async function as(actor,sql,args=[]) {
  await db.exec('SET ROLE authenticated');
  try { await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[actor??'']); return await db.query(sql,args); }
  finally { await db.exec('RESET ROLE'); }
 }
 const resolve=(actor=R,subject=A,fingerprint=fp)=>as(actor,"SELECT contributor_candidate.resolve($1,'sources',$2,$3,'contributed','2026-01-01',$4) AS id",[subject,S,E,fingerprint]);
 const page=async(actor=A,offset=0,size=250)=>(await as(actor,'SELECT contributor_candidate.export_page($1,$2) AS result',[offset,size])).rows[0].result;
 return {db,as,resolve,page};
}
async function withFixture(run) { const f=await fixture(); try {await run(f);} finally {await f.db.close();} }
test('requester isolation, strict projection, audit attribution and duplicate rejection',()=>withFixture(async({db,resolve,page})=>{
 await resolve(); assert.equal((await page()).total,1); assert.deepEqual(await page(B),{total:0,rows:[]});
 const row=(await page()).rows[0]; assert.deepEqual(Object.keys(row).sort(),['action','occurred_at','source_kind']);
 assert.doesNotMatch(JSON.stringify(row),/SECRET|00000000|fingerprint|evidence|reviewer/);
 const audit=(await db.query('SELECT subject,reviewer,evidence_ref FROM contributor_candidate.decisions')).rows[0];
 assert.deepEqual(audit,{subject:A,reviewer:R,evidence_ref:E}); await assert.rejects(resolve(),/unique/);
}));
test('ordinary accounts cannot resolve, revoke or directly access private data',()=>withFixture(async({as,resolve})=>{
 for(const actor of [A,B,null]) await assert.rejects(resolve(actor),/denied/);
 await assert.rejects(as(A,'SELECT contributor_candidate.revoke(1)'),/denied/);
 for(const table of ['accounts','reviewers','source_records','evidence','decisions']) {
  await assert.rejects(as(A,`SELECT * FROM contributor_candidate.${table}`),/permission denied/);
  await assert.rejects(as(A,`DELETE FROM contributor_candidate.${table}`),/permission denied/);
 }
}));
test('anonymous, invalid account, stale fingerprint and invalid pages fail closed',()=>withFixture(async({db,resolve,page})=>{
 await assert.rejects(page(null),/authentication_required/);
 for(const [offset,size] of [[-1,1],[0,0],[0,251],[null,10],[0,null]]) await assert.rejects(page(A,offset,size),/invalid_page/);
 await assert.rejects(resolve(R,uid(99)),/evidence_binding_invalid/);
 await assert.rejects(resolve(R,A,new Uint8Array(32)),/source_changed_or_missing/);
 await db.exec('SET ROLE anon');
 try {await assert.rejects(db.query('SELECT contributor_candidate.export_page()'),/permission denied/);} finally {await db.exec('RESET ROLE');}
}));
test('source mutation and soft deletion invalidate decisions without destroying audit',()=>withFixture(async({db,resolve,page})=>{
 await resolve(); await db.exec("UPDATE contributor_candidate.source_records SET body=body || '{\"changed\":true}'");
 assert.equal((await page()).total,0); await assert.rejects(resolve(),/source_changed_or_missing/);
 await db.exec("UPDATE contributor_candidate.source_records SET body=body-'changed',deleted_at=now()");
 assert.equal((await page()).total,0); await assert.rejects(resolve(),/source_changed_or_missing/);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM contributor_candidate.decisions')).rows[0].n,1);
}));
test('decision revocation and reviewer deactivation remove export eligibility',()=>withFixture(async({db,as,resolve,page})=>{
 const id=(await resolve()).rows[0].id;
 await as(R,'SELECT contributor_candidate.revoke($1)',[id]); assert.equal((await page()).total,0);
 await assert.rejects(as(R,'SELECT contributor_candidate.revoke($1)',[id]),/active_decision_missing/);
 await resolve(); assert.equal((await page()).total,1);
 await db.exec('UPDATE contributor_candidate.reviewers SET active=false');
 assert.equal((await page()).total,0); await assert.rejects(resolve(),/denied/);
}));
test('all four relation kinds and 1005 records have exact deterministic pagination',()=>withFixture(async({db,page})=>{
 await db.query(`INSERT INTO contributor_candidate.source_records
 SELECT (ARRAY['library_sources','source_batches','source_chunks','sources'])[1+(n%4)],
 ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,jsonb_build_object('private',n),null FROM generate_series(1,1005)n`);
 await db.query(`INSERT INTO contributor_candidate.evidence
 SELECT id,$1,relation,id,sha256(convert_to(body::text,'UTF8')),$2,'verified',
 '2026-01-01'::timestamptz+(row_number() OVER(ORDER BY relation,id))*interval '1 second',null
 FROM contributor_candidate.source_records WHERE id<>$3 ORDER BY relation,id`,[A,R,S]);
 await db.query(`INSERT INTO contributor_candidate.decisions(subject,relation,record_id,fingerprint,reviewer,evidence_ref,action,occurred_at)
 SELECT $1,relation,id,sha256(convert_to(body::text,'UTF8')),$2,id,'verified','2026-01-01'::timestamptz+(row_number() OVER(ORDER BY relation,id))*interval '1 second'
 FROM contributor_candidate.source_records WHERE id<>$3 ORDER BY relation,id`,[A,R,S]);
 const rows=[]; for(let offset=0;offset<1005;offset+=250) {const p=await page(A,offset); assert.equal(p.total,1005); rows.push(...p.rows);}
 assert.equal(rows.length,1005); assert.equal(new Set(rows.map(r=>r.occurred_at)).size,1005);
 assert.equal(new Set(rows.map(r=>r.source_kind)).size,4); assert.deepEqual((await page(A,1005)).rows,[]);
 assert.deepEqual((await page()).rows,rows.slice(0,250)); assert.equal((await page(B)).total,0);
}));

test('evidence subject, source, reviewer, action, time and digest must match',()=>withFixture(async({db,resolve})=>{
 await db.query("INSERT INTO contributor_candidate.source_records VALUES ('sources',$1,'{}',null)",[uid(90)]);
 await db.exec('CREATE TEMP TABLE saved_evidence AS SELECT * FROM contributor_candidate.evidence');
 const mutations=["record_id='"+uid(90)+"'","subject='"+B+"'", "reviewer='"+B+"'", "action='verified'", "occurred_at=occurred_at+interval '1 second'", "fingerprint=decode('00','hex')", "revoked_at=now()"];
 await db.query('INSERT INTO contributor_candidate.reviewers VALUES ($1,true)',[B]);
 for(const mutation of mutations) {
  await db.exec('UPDATE contributor_candidate.evidence SET '+mutation);
  await assert.rejects(resolve(),/evidence_binding_invalid/);
  await db.exec('DELETE FROM contributor_candidate.evidence; INSERT INTO contributor_candidate.evidence SELECT * FROM saved_evidence');
 }
 await db.exec('DELETE FROM contributor_candidate.evidence');
 await assert.rejects(resolve(),/evidence_binding_invalid/);
}));
test('evidence revocation removes an already approved export without exposing evidence',()=>withFixture(async({db,resolve,page})=>{
 await resolve(); assert.equal((await page()).total,1);
 await db.exec('UPDATE contributor_candidate.evidence SET revoked_at=now()');
 assert.deepEqual(await page(),{total:0,rows:[]});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM contributor_candidate.decisions')).rows[0].n,1);
}));
