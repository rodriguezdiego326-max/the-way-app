import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {installReleaseFixture} from './release-fixture.mjs';
import {installAskFixture} from './ask-session-checks.mjs';

const read=name=>readFileSync(new URL(name+'.sql',import.meta.url),'utf8');

test('optional balance catalog identifies missing, drifted and overexposed readers without changing usage',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 await installReleaseFixture(sql=>db.exec(sql));
 await installAskFixture(sql=>db.exec(sql));
 const states=async()=> (await db.exec(read('ask-allowance-readiness')))[2].rows.map(r=>r.result);
 const absent=['missing','missing'];
 assert.deepEqual(await states(),absent);
 await db.exec(read('ask-allowance'));
 assert.deepEqual(await states(),['matched','matched']);
 const internal='billing_candidate.session_ask_allowance(uuid,uuid,boolean)';
 const api='public.billing_session_ask_allowance(uuid,uuid,boolean)';
 for(const [sql,result] of [
  ['grant execute on function '+api+' to authenticated',['matched','review_permissions']],
  ['grant execute on function '+internal+' to public',['review_permissions','matched']],
  ['revoke execute on function '+internal+' from service_role',['review_permissions','matched']],
  ['alter function '+api+' volatile',['matched','review_definition']],
  ['alter function '+internal+' reset search_path',['review_permissions','matched']],
  ["create function public.billing_session_ask_allowance() returns jsonb language sql as 'select null::jsonb'",
   ['matched','matched','unexpected_signature']]
 ]){
  await db.exec('begin;'+sql);
  try{
   const rows=(await db.exec(read('ask-allowance-readiness').split('begin read only;')[1].split('rollback;')[0]))[1].rows;
   assert.deepEqual(rows.map(r=>r.result),result);
  }finally{await db.exec('rollback')}
 }
 await db.exec('begin;drop function '+api+';drop function '+internal+';commit;');
 assert.deepEqual(await states(),absent);
 assert.equal((await db.query('select count(*)::int n from billing_candidate.daily_usage')).rows[0].n,0);
});
