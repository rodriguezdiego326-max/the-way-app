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
 ${await readFile(new URL('./candidate.sql',import.meta.url),'utf8')}
 ${await readFile(new URL('./consistency.sql',import.meta.url),'utf8')}
 ${await readFile(new URL('./lifecycle.sql',import.meta.url),'utf8')}`);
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
 const resolve=(actor=R,subject=A,fingerprint=fp,evidence=E)=>as(actor,"SELECT contributor_candidate.resolve($1,'sources',$2,$3,'contributed','2026-01-01',$4) AS id",[subject,S,evidence,fingerprint]);
 const checked=async(actor=A,offset=0,size=250,token=null)=>(await as(actor,'SELECT contributor_candidate.export_checked_page($1,$2,$3) AS result',[offset,size,token])).rows[0].result;
 const page=async(actor=A,offset=0,size=250)=>{
  const token=offset>0?(await checked(actor)).snapshot_id:null;
  const {snapshot_id: _snapshot,...data}=await checked(actor,offset,size,token); return data;
 };
 return {db,as,resolve,page,checked};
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
 for(const table of ['accounts','reviewers','source_records','evidence','decisions','source_parents','export_generation']) {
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
test('all four relation kinds and 1005 records have exact deterministic pagination',()=>withFixture(async({db,page,checked})=>{
 await db.query(`INSERT INTO contributor_candidate.source_records
 SELECT (ARRAY['library_sources','source_batches','source_chunks','sources'])[1+(n%4)],
 ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,jsonb_build_object('private',n),null FROM generate_series(1,1005)n`);
 await db.exec(`INSERT INTO contributor_candidate.source_parents
 SELECT relation,id,'library_sources',(SELECT id FROM contributor_candidate.source_records WHERE relation='library_sources' ORDER BY id LIMIT 1)
 FROM contributor_candidate.source_records WHERE relation='source_chunks'`);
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
 const {collectContributorExport}=await import('./collect.mjs');
 assert.deepEqual(await collectContributorExport((o,s,t)=>checked(A,o,s,t)),{total:1005,rows});
 let calls=0;
 await assert.rejects(collectContributorExport(async(o,s,t)=>{
  if(++calls===2) await db.exec('UPDATE contributor_candidate.evidence SET revoked_at=now()');
  return checked(A,o,s,t);
 }),/export_snapshot_changed/);
}));

test('evidence subject, source, reviewer, action, time and digest must match',()=>withFixture(async({db,resolve})=>{
 await db.query("INSERT INTO contributor_candidate.source_records VALUES ('sources',$1,'{}',null)",[uid(90)]);
 await db.query('INSERT INTO contributor_candidate.reviewers VALUES ($1,true)',[B]);
 const overrides=[{record_id:uid(90)},{subject:B},{reviewer:B},{action:'verified'},
 {occurred_at:'2026-01-02'},{fingerprint:'\\x00'},{revoked_at:'2026-01-01'}];
 let n=100;
 for(const override of overrides) {
  const id=uid(n++);
  await db.query(`INSERT INTO contributor_candidate.evidence
   SELECT (jsonb_populate_record(NULL::contributor_candidate.evidence,to_jsonb(e)||$1::jsonb)).*
   FROM contributor_candidate.evidence e WHERE id=$2`,[JSON.stringify({...override,id}),E]);
  await assert.rejects(resolve(R,A,undefined,id),/evidence_binding_invalid/);
 }
 await assert.rejects(resolve(R,A,undefined,uid(999)),/evidence_binding_invalid/);
}));
test('evidence revocation removes an already approved export without exposing evidence',()=>withFixture(async({db,resolve,page})=>{
 await resolve(); assert.equal((await page()).total,1);
 await db.exec('UPDATE contributor_candidate.evidence SET revoked_at=now()');
 assert.deepEqual(await page(),{total:0,rows:[]});
 assert.equal((await db.query('SELECT count(*)::int AS n FROM contributor_candidate.decisions')).rows[0].n,1);
}));

test('source restoration cannot revive old evidence',()=>withFixture(async({db,resolve,page})=>{
 await resolve(); await db.exec("UPDATE contributor_candidate.source_records SET body=body||'{\"changed\":true}'; UPDATE contributor_candidate.source_records SET body=body-'changed'");
 assert.equal((await page()).total,0); await assert.rejects(resolve(),/evidence_binding_invalid/);
}));
test('chunk requires parent and parent mutation/restoration permanently invalidates evidence',()=>withFixture(async({db,as,page})=>{
 const child=uid(20),parent=uid(21); let ev=uid(22);
 await db.query("INSERT INTO contributor_candidate.source_records VALUES ('source_chunks',$1,'{}',null),('library_sources',$2,'{}',null)",[child,parent]);
 const fp=(await db.query("SELECT sha256(convert_to('{}'::jsonb::text,'UTF8')) AS fp")).rows[0].fp;
 await db.query("INSERT INTO contributor_candidate.evidence VALUES ($1,$2,'source_chunks',$3,$4,$5,'verified','2026-01-01',null)",[ev,A,child,fp,R]);
 const approve=()=>as(R,"SELECT contributor_candidate.resolve($1,'source_chunks',$2,$3,'verified','2026-01-01',$4)",[A,child,ev,fp]);
 await assert.rejects(approve(),/source_parent_missing/);
 await db.query("INSERT INTO contributor_candidate.source_parents VALUES ('source_chunks',$1,'library_sources',$2)",[child,parent]);
 // New parent association requires newly provisioned evidence, not reused evidence.
 await assert.rejects(approve(),/evidence_binding_invalid/);
 ev=uid(23);
 await db.query("INSERT INTO contributor_candidate.evidence VALUES ($1,$2,'source_chunks',$3,$4,$5,'verified','2026-01-01',null)",[ev,A,child,fp,R]);
 await approve(); assert.equal((await page()).total,1);
 await db.query("UPDATE contributor_candidate.source_records SET deleted_at=now() WHERE id=$1",[parent]);
 assert.equal((await page()).total,0);
 await db.query('UPDATE contributor_candidate.source_records SET deleted_at=null WHERE id=$1',[parent]);
 assert.equal((await page()).total,0); await assert.rejects(approve(),/evidence_binding_invalid/);
}));
test('snapshot tokens reject account switches, missing continuation and intervening writes',()=>withFixture(async({db,as,resolve,checked})=>{
 await resolve(); const first=await checked();
 await assert.rejects(checked(B,0,250,first.snapshot_id),/export_snapshot_changed/);
 await assert.rejects(checked(A,1),/export_snapshot_changed/);
 await assert.rejects(as(A,'SELECT contributor_candidate.export_page()'),/permission denied/);
 await db.exec('UPDATE contributor_candidate.evidence SET revoked_at=now()');
 await assert.rejects(checked(A,1,250,first.snapshot_id),/export_snapshot_changed/);
 await assert.rejects(checked(A,0,1,first.snapshot_id),/export_snapshot_changed/);
}));
test('collector returns complete rows only after final recheck and rejects revoked final page',()=>withFixture(async({db,resolve,checked})=>{
 const {collectContributorExport}=await import('./collect.mjs');
 await resolve(); const result=await collectContributorExport((o,s,t)=>checked(A,o,s,t)); assert.equal(result.total,1);
 let calls=0;
 await assert.rejects(collectContributorExport(async(o,s,t)=>{
  if(++calls===2) await db.exec('UPDATE contributor_candidate.reviewers SET active=false');
  return checked(A,o,s,t);
 }),/export_snapshot_changed/);
}));
test('collector detects truncated pages and unexpected content',async()=>{
 const {collectContributorExport}=await import('./collect.mjs');
 const token='a'.repeat(64);
 await assert.rejects(collectContributorExport(async()=>({snapshot_id:token,total:2,rows:[]})),/incomplete/);
 await assert.rejects(collectContributorExport(async()=>({snapshot_id:token,total:1,rows:[{source_kind:'sources',action:'verified',occurred_at:'2026-01-01',licensed_body:'secret'}]})),/invalid_export_row/);
});

test('evidence and decision bindings resist edits, deletion, truncation and un-revocation',()=>withFixture(async({db,as,resolve})=>{
 const id=(await resolve()).rows[0].id;
 for(const [table,changes,error] of [
  ['evidence',["subject='"+B+"'","action='verified'","occurred_at=occurred_at+interval '1 second'","fingerprint=decode('00','hex')"],'evidence_binding_immutable'],
  ['decisions',["subject='"+B+"'","action='verified'","decided_at=decided_at+interval '1 second'"],'decision_binding_immutable']
 ]) {
  for(const change of changes) await assert.rejects(db.exec(`UPDATE contributor_candidate.${table} SET ${change}`),new RegExp(error));
  await assert.rejects(db.exec(`DELETE FROM contributor_candidate.${table}`),/audit_removal_denied/);
  await assert.rejects(db.exec(`TRUNCATE contributor_candidate.${table} CASCADE`),/audit_removal_denied/);
 }
 await db.exec('UPDATE contributor_candidate.evidence SET revoked_at=clock_timestamp()');
 await as(R,'SELECT contributor_candidate.revoke($1)',[id]);
 for(const table of ['evidence','decisions']) {
  await assert.rejects(db.exec(`UPDATE contributor_candidate.${table} SET revoked_at=NULL`),/revocation_immutable/);
  await assert.rejects(db.exec(`UPDATE contributor_candidate.${table} SET revoked_at=revoked_at+interval '1 second'`),/revocation_immutable/);
 }
 assert.equal((await db.query('SELECT count(*)::int AS n FROM contributor_candidate.decisions')).rows[0].n,1);
}));
test('reviewer reactivation requires new evidence and explicit replacement decision',()=>withFixture(async({db,as,resolve,page,checked})=>{
 const id=(await resolve()).rows[0].id; const token=(await checked()).snapshot_id;
 await db.exec('UPDATE contributor_candidate.reviewers SET active=false');
 assert.equal((await page()).total,0);
 await assert.rejects(resolve(),/denied/);
 await db.exec('UPDATE contributor_candidate.reviewers SET active=true');
 assert.equal((await page()).total,0); await assert.rejects(resolve(),/evidence_binding_invalid/);
 await assert.rejects(checked(A,0,1,token),/export_snapshot_changed/);
 await assert.rejects(db.query('UPDATE contributor_candidate.reviewers SET id=$1',[B]),/reviewer_identity_immutable/);
 const replacement=uid(500);
 await db.query(`INSERT INTO contributor_candidate.evidence
 SELECT $1,subject,relation,record_id,fingerprint,reviewer,action,occurred_at,NULL FROM contributor_candidate.evidence WHERE id=$2`,[replacement,E]);
 await assert.rejects(resolve(R,A,undefined,replacement),/unique/);
 await as(R,'SELECT contributor_candidate.revoke($1)',[id]);
 await resolve(R,A,undefined,replacement);
 assert.equal((await page()).total,1); assert.equal((await page(B)).total,0);
 const history=(await db.query('SELECT count(*)::int AS total,count(revoked_at)::int AS revoked FROM contributor_candidate.decisions')).rows[0];
 assert.deepEqual(history,{total:2,revoked:1});
}));
