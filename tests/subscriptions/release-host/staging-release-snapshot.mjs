// Operator report only. One read-only statement for the two Sandbox tracks.
// The Apple step always comes from the regular Build 363 preflight. The
// separate Staging Family plan cannot establish this device's entitlement.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {preflight as apple} from '../customer-sandbox/billing-retry/grace/preflight-363.mjs';
import {preflight as ask} from './staging-ask-storage.mjs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export function projection(source){
 const parts=sqlStatements(source).map(o=>o.text);
 assert.equal(parts.shift(),'begin read only;');
 assert.equal(parts.pop(),'rollback;');
 if(parts[0]==='set local search_path=pg_catalog;')parts.shift();
 assert.equal(parts.length,1);
 assert.match(parts[0],/^(with|select)\s/i);
 return parts[0].replace(/;$/,'');
}
const catalog=JSON.parse(read('extended-export-catalog.json'));
assert.equal(catalog.length,6);
assert.equal(new Set(catalog.map(r=>r.name)).size,6);
const expected=JSON.stringify(catalog).replaceAll("'","''");
const inputs={
 regular:apple,ask,history_start:read('ask-history-readiness.sql'),monitor:read('staging-subscription-alert.sql'),
 memory:read('memory-readiness.sql'),family:read('family-readiness.sql'),ledger:read('ledger-readiness.sql'),
 exports:read('extended-export-readiness.sql'),privacy:read('privacy-write-readiness.sql')
};
const sections=Object.entries(inputs).map(([key,sql])=>key+' as (\n'+projection(sql)+'\n)');
export const snapshot=`begin read only;
set local search_path=pg_catalog;
with ${sections.join(',\n')}
select jsonb_build_object(
 'checked_at',statement_timestamp(),
 'regular_363',(select to_jsonb(r) from regular r),
 'staging_monitor',(select staging_subscription_alert from monitor),
 'ask',(select to_jsonb(a) from ask a),
 'family',(select jsonb_build_object('total',count(*),'matched',count(*) filter(where result='matched')) from family),
 'ledger',(select jsonb_build_object('total',count(*),'matched',count(*) filter(where result='matched')) from ledger),
 'six_export_routines_match',(select coalesce(jsonb_agg(to_jsonb(e) order by e.name collate "C")='${expected}'::jsonb,false) from exports e),
 'memory_sources',(select jsonb_build_object('total',count(*),'ready_for_test',count(*) filter(where result='test_signed_in')) from memory),
 'history_start',(select result from history_start),
 'permissions',(select jsonb_agg(to_jsonb(p) order by p.relation,p.operation,p.fields) from privacy p)
) as staging_release_snapshot;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(snapshot);
