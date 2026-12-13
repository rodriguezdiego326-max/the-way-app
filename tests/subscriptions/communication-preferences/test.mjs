import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),C=id(3),stamp='2026-12-01T12:00:00+00:00';
async function fixture(run) {
 const db=new PGlite();
 try {
 await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
 CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid REFERENCES auth.users(id),not_after timestamptz);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT current_setting('request.jwt.claims',true)::jsonb$$;
 ${await readFile(new URL('./adapter.sql',import.meta.url),'utf8')}
 ${await readFile(new URL('./projection.sql',import.meta.url),'utf8')}
 CREATE TABLE private.mutation_canary(n integer); INSERT INTO private.mutation_canary VALUES(0);
 CREATE FUNCTION private.detect_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN UPDATE private.mutation_canary SET n=n+1; RETURN NULL; END$$;
 CREATE TRIGGER mutation_canary AFTER INSERT OR UPDATE OR DELETE ON private.communication_preferences FOR EACH STATEMENT EXECUTE FUNCTION private.detect_mutation();`);
 for(const actor of [A,B,C]) {
  await db.query('INSERT INTO auth.users(id,banned_until) VALUES($1,null)',[actor]);
  await db.query("INSERT INTO auth.sessions VALUES($1,$2,now()+interval '1 hour')",[id(Number(actor.slice(-12))+100),actor]);
 }
 await db.query(`INSERT INTO private.communication_preferences VALUES
 ($1,'email',false,$3),($1,'push',true,$3),($1,'in_app',false,$3),($2,'email',true,$3)`,[A,B,stamp]);
 await db.exec('UPDATE private.mutation_canary SET n=0');
 const call=(actor=A,patch={},role='authenticated')=>db.transaction(async tx=>{
  await tx.exec('SET LOCAL ROLE '+role);
  await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[actor??'',JSON.stringify({sub:actor,role:'authenticated',session_id:id(Number((actor??A).slice(-12))+100),exp:Math.floor(Date.now()/1000)+3600,...patch})]);
  return (await tx.query('SELECT preference_export_candidate.export_preferences() AS result')).rows[0].result;
 });
 await run({db,call});
 } finally {await db.close();}
}
test('exact A/B projection preserves false and does not fabricate missing preferences',()=>fixture(async({call})=>{
 assert.deepEqual(await call(A),{schema_version:1,communication_preferences:[
 {channel:'email',opted_in:false,updated_at:stamp},{channel:'in_app',opted_in:false,updated_at:stamp},{channel:'push',opted_in:true,updated_at:stamp}]});
 assert.deepEqual(await call(B),{schema_version:1,communication_preferences:[{channel:'email',opted_in:true,updated_at:stamp}]});
 assert.deepEqual(await call(C),{schema_version:1,communication_preferences:[]});
 assert.doesNotMatch(JSON.stringify(await call(A)),/profile_id|00000000|session|token/);
}));
test('anonymous, expired, missing, malformed and mismatched claims are denied',()=>fixture(async({call})=>{
 for(const patch of [{exp:0},{exp:null},{exp:'NaN'},{exp:'Infinity'},{exp:'garbage'},
 {session_id:null},{session_id:'invalid'},{session_id:id(102)},{sub:B},{role:'service_role'}])
 await assert.rejects(call(A,patch),/export_authentication_required/);
 await assert.rejects(call(null),/export_authentication_required/);
 for(const role of ['anon','service_role']) await assert.rejects(call(A,{},role),/permission denied/);
}));
test('revoked/expired sessions and banned or missing accounts cannot export',()=>fixture(async({db,call})=>{
 await db.query('DELETE FROM auth.sessions WHERE user_id=$1',[A]); await assert.rejects(call(A),/export_authentication_required/);
 await db.query("UPDATE auth.sessions SET not_after=now()-interval '1 second' WHERE user_id=$1",[B]); await assert.rejects(call(B),/export_authentication_required/);
 await db.query("UPDATE auth.users SET banned_until=now()+interval '1 day' WHERE id=$1",[C]); await assert.rejects(call(C),/export_authentication_required/);
 await db.query('UPDATE auth.users SET banned_until=null,deleted_at=now() WHERE id=$1',[C]); await assert.rejects(call(C),/export_authentication_required/);
 await db.query('UPDATE auth.users SET deleted_at=null,is_anonymous=true WHERE id=$1',[C]); await assert.rejects(call(C),/export_authentication_required/);
 await assert.rejects(call(id(99)),/export_authentication_required/);
}));
test('export is repeatable and does not change consent or fire mutation triggers',()=>fixture(async({db,call})=>{
 const before=(await db.query('SELECT * FROM private.communication_preferences ORDER BY profile_id,channel')).rows;
 for(const actor of [A,B,C,A]) await call(actor);
 assert.deepEqual((await db.query('SELECT * FROM private.communication_preferences ORDER BY profile_id,channel')).rows,before);
 assert.equal((await db.query('SELECT n FROM private.mutation_canary')).rows[0].n,0);
}));
test('private table access and arbitrary-subject RPC signatures remain unavailable',()=>fixture(async({db})=>{
 for(const sql of ['SELECT * FROM private.communication_preferences',"UPDATE private.communication_preferences SET opted_in=true",'DELETE FROM private.communication_preferences']) {
 await assert.rejects(db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE authenticated');await tx.exec(sql);}),/permission denied/);
 }
 await assert.rejects(db.query('SELECT preference_export_candidate.export_preferences($1)',[B]),/does not exist/);
}));
