import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
test('reader comparison exports only counts, status and whole-table digests',()=>{
 const raw=readFileSync(new URL('./continuity-preflight.sql',import.meta.url),'utf8');
 const parts=sqlStatements(raw).map(x=>x.text);
 assert.deepEqual(parts.slice(0,3),['begin read only;','set local search_path=pg_catalog;', "set local statement_timeout='4s';"]);
 assert.equal(parts.length,5);
 assert.equal(parts.at(-1),'rollback;');
 const query=parts[3];
 assert.doesNotMatch(query,/\b(insert|update|delete|alter|execute|create|drop|call|set_config)\b/i);
 assert.equal(query.match(/encode\(sha256\(convert_to\(coalesce\(jsonb_agg/g).length,3);
 assert.match(query,/remaining_probes/);
 for(const name of ['ask_conversations','ask_messages','memories']){
  assert.ok(query.includes('from public.'+name+' t)'));
 }
});
