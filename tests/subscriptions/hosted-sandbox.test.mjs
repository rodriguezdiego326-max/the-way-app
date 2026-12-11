import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
await db.exec(read('./hosted-sandbox/receipts.sql'));
after(()=>db.close());
const id='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',now=new Date().toISOString();
async function call(role,hash='a'.repeat(64)){
 await db.exec('set role '+role);
 try{return (await db.query('select public.record_apple_sandbox_test_receipt($1,$2,$3) result',[id,hash,now])).rows[0].result;}
 finally{await db.exec('reset role');}
}
test('deployment bundle contains exact validated receiver and trust root',()=>{
 assert.equal(read('./hosted-sandbox/receiver.ts'),read('./sandbox-test-receiver.ts'));
 assert.equal(read('./hosted-sandbox/appleRoot.ts'),read('../../supabase/functions/apple-subscription-sandbox/appleRoot.ts'));
 const s=read('./hosted-sandbox/index.ts');
 assert.match(s,/Environment\.SANDBOX/);
 assert.match(s,/SignedDataVerifier\(\[root\],true/);
 assert.match(s,/db\.rpc\('record_apple_sandbox_test_receipt'/);
 assert.doesNotMatch(s,/console\.log|Environment\.PRODUCTION/);
 assert.match(s,/log:event=>console\.info\(JSON\.stringify\(event\)\)/);
});
test('hosted API bridge acknowledges only stored or identical receipt',async()=>{
 assert.equal(await call('service_role'),'stored');
 assert.equal(await call('service_role'),'already_stored');
 assert.equal(await call('service_role','b'.repeat(64)),'conflict');
 assert.equal((await db.query('select count(*)::int n from apple_sandbox_diagnostics.receipts')).rows[0].n,1);
});
test('anonymous and authenticated roles cannot call either writer or access storage',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(call(role),/permission denied/);
  await db.exec('set role '+role);
  try{
   await assert.rejects(db.query('select apple_sandbox_diagnostics.record_test($1,$2,$3)',[id,'a'.repeat(64),now]),/permission denied/);
   await assert.rejects(db.query('select * from apple_sandbox_diagnostics.receipts'),/permission denied/);
  }finally{await db.exec('reset role');}
 }
});
test('service role cannot directly read the receipt table; API wrapper is invoker',async()=>{
 await db.exec('set role service_role');
 try{await assert.rejects(db.query('select * from apple_sandbox_diagnostics.receipts'),/permission denied/);}
 finally{await db.exec('reset role');}
 const r=await db.query("select prosecdef from pg_proc where oid='public.record_apple_sandbox_test_receipt(uuid,text,timestamptz)'::regprocedure");
 assert.equal(r.rows[0].prosecdef,false);
});
