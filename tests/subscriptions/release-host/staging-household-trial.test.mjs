import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deletionBody,deletionTables} from './deletion-catalog.mjs';

const trial=readFileSync(new URL('staging-household-trial.sql',import.meta.url),'utf8');
const absent=['accountability_relationships','church_admin_claims','church_memberships',
 'circle_check_ins','circle_invitations','circle_members','encouragements','group_discussions',
 'prayer_acknowledgements','shared_prayers','shared_reflections','shared_scripture_studies',
 'theological_concern_reports'];
test('pinned deletion procedure matches the 45-table Staging subset exactly',()=>{
 const from='DELETE FROM public.legacy_events';
 const end='INSERT INTO public.account_deletion_audit';
 const included=deletionBody.slice(deletionBody.indexOf(from),deletionBody.indexOf(end))
  .split('\n').filter(l=>!absent.includes(l.match(/^DELETE FROM public\.(\w+)/)?.[1])).join('\n').trim();
 const actual=trial.slice(trial.indexOf(from),trial.indexOf('if pass=1 then raise')).trim();
 assert.equal(actual,included);
 const names=[...new Set([...actual.matchAll(/public\.(\w+)/g)].map(m=>m[1]))].sort();
 assert.equal(names.length,45);
 assert.deepEqual(names,deletionTables.filter(n=>n!=='account_deletion_audit'&&!absent.includes(n)));
});
test('trial contains a guarded inner abort and unconditional outer rollback',()=>{
 assert.equal(trial.match(/\bbegin;/gi)?.length,1);
 assert.match(trial,/unexpected staging fingerprint/);
 assert.match(trial,/raise exception using errcode='P7142'[\s\S]*exception when sqlstate 'P7142'[\s\S]*baseline not restored/);
 assert.match(trial,/rollback;\s*$/);
 assert.doesNotMatch(trial,/\b(commit|truncate|drop|alter|grant|create|execute|http_post)\b/i);
 assert.doesNotMatch(trial,/delete from auth\.|update auth\./i);
});
test('no existing account or transaction selected as a test identity',()=>{
 assert.match(trial,/holder uuid:=gen_random_uuid\(\); guest uuid:=gen_random_uuid\(\)/);
 assert.match(trial,/insert into auth.users\(id\) values\s*\(holder\),\(guest\)/);
 assert.match(trial,/original_transaction_id in \(family_original,personal_original\)/);
 assert.equal(trial.match(/p_user_id:=/g)?.length,1);
 assert.match(trial,/p_user_id:=holder;/);
});
