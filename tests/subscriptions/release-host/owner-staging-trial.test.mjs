import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const trial=read('owner-staging-trial.sql');

test('staging trial always uses the exact reviewed candidate',()=>{
  const parts=trial.split('$candidate$');
  assert.equal(parts.length,3);
  assert.equal(parts[1],'\n'+read('owner-read-candidate.sql')+'\n');
});
test('staging trial retains both rollback boundaries and preconditions',()=>{
  assert.doesNotMatch(trial,/\b(?:commit|truncate|drop|dblink)\b/i);
  assert.match(trial,/^begin;$/m);
  assert.match(trial,/rollback;\s*$/);
  const body=trial.split('execute $candidate$');
  assert.equal(body.length,2);
  for(const gate of ['unexpected staging fingerprint','pg_try_advisory_xact_lock','release_enabled() is not false',
    'review non-idle environment','requires empty staging fixtures and no installed preview'])assert.ok(body[0].includes(gate));
  assert.match(body[1],/raise exception using errcode='P7142'[\s\S]*exception when sqlstate 'P7142'[\s\S]*baseline not restored[\s\S]*as rolled_back/);
});
