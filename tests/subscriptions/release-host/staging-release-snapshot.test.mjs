import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {preflight as apple,earliest} from '../customer-sandbox/billing-retry/grace/preflight-363.mjs';
import {preflight as ask} from './staging-ask-storage.mjs';
import {projection,snapshot} from './staging-release-snapshot.mjs';

test('the operator report keeps all nine checks inside one read-only statement',()=>{
 const body=projection(snapshot);
 assert.equal(sqlStatements(snapshot).length,4);
 for(const sql of [apple,ask,...['ask-history-readiness','staging-subscription-alert','privacy-write-readiness','extended-export-readiness',
  'family-readiness','ledger-readiness','memory-readiness'].map(name=>readFileSync(new URL(name+'.sql',import.meta.url),'utf8'))]){
  assert.equal(body.split(projection(sql)).length,2);
 }
 assert.doesNotMatch(body,/\b(insert into|delete from|update public\.|alter table|drop table|create table|set_config|pg_try_advisory_xact_lock|nextval)\b/i);
});
test('regular Sandbox and dedicated Staging remain distinct in the combined report',()=>{
 const body=projection(snapshot);
 assert.ok(body.includes(earliest));
 assert.ok(body.includes("'regular_363',(select to_jsonb(r) from regular r)"));
 assert.ok(body.includes("'staging_monitor',(select staging_subscription_alert from monitor)"));
 const fields=body.slice(body.lastIndexOf("'regular_363',"));
 assert.doesNotMatch(fields,/\b(account_id|session_id|user_id|original_transaction_id|transaction_id|signed_transaction|access_token)\b/);
 assert.ok(fields.includes('six_export_routines_match'));
 assert.ok(fields.includes("'ready_for_test',count(*) filter(where result='test_signed_in')"));
});
test('a changed transaction envelope or extra statement stops assembly',()=>{
 for(const changed of [apple.replace('read only','read write'),apple.replace('rollback;','commit;'),
  apple.replace('rollback;','select 2; rollback;'),ask.replace('pg_catalog','public'),
  'begin read only; delete from dummy; rollback;'])assert.throws(()=>projection(changed));
});
