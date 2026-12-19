import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packet} from './continuity-packet.mjs';
const build=()=>packet({sha:'0'.repeat(40),branch:'codex/staging-continuity-run-363-5',run:'3',expires:1});
const file=name=>build().find(f=>f.name===name).content;
test('only the job-bound gateway may receive a request',()=>{
 const listeners=build().filter(f=>f.content.includes('Deno.serve(')).map(f=>f.name);
 assert.deepEqual(listeners,['index.ts']);
 const handler=file('close-handler.ts');
 assert.doesNotMatch(handler,/createClient|SERVICE_ROLE_KEY/);
 assert.match(handler,/!await verifyActive/);
 assert.match(handler,/admin\.auth\.getUser\(token\)/);
});
test('the fixture cleanup cannot install or invoke the absent customer procedure',()=>{
 const block=file('closure-block.ts');
 assert.doesNotMatch(block,/create function|drop table|truncate|auth\.users|public\.account_deletion_audit/i);
 assert.equal(block.match(/create temporary table pg_temp\./g)?.length,14);
 assert.equal(block.match(/on commit drop;/g)?.length,14);
 assert.match(block,/solapath.fail_audit/);
 assert.match(block,/insert into pg_temp.account_deletion_audit/i);
 const adapter=file('continuity-close.ts');
 assert.match(adapter,/billing_candidate\.check_active_session/);
 assert.match(adapter,/raw_app_meta_data->>'solapath_run'/);
 assert.match(adapter,/args.p_user_id===a.id/);
 assert.match(adapter,/await owned\(\);await dispose\(a.id\)/);
 assert.doesNotMatch(adapter,/admin\.auth\.admin\.(deleteUser|updateUserById)/);
});

test('only schema qualifiers change inside the original body',async()=>{
 const {deletionBody,deletionTables}=await import('./deletion-catalog.mjs');
 const {compile}=await import('./continuity-deletion.mjs');
 const sql=compile();
 const actual=sql.slice(sql.indexOf('\nDECLARE'),sql.indexOf('\n  if not ((select count(*)=1'));
 assert.equal(actual.replaceAll('pg_temp.','public.'),deletionBody);
 for(const schema of ['public','pg_temp']){
  const targets=new Set([...actual.matchAll(new RegExp(schema+'\\.(\\w+)','g'))].map(m=>m[1]));
  assert.equal(targets.size,schema==='public'?45:14);
  for(const t of targets)assert.ok(deletionTables.includes(t));
 }
 assert.equal(sql.match(/values \(target_id\),\(peer_id\);/g)?.length,16);
 assert.doesNotMatch(sql,/\b(grant|alter|truncate|execute|rollback)\b/i);
});
