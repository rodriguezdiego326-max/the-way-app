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

test('revocation and expired session exercise stays inside an aborted branch',()=>{
 const section=trial.slice(trial.indexOf('  -- Revoke a still-current'),trial.indexOf('  if public.billing_bind_purchase(personal_original'));
 assert.match(trial,/insert into auth.sessions\(id,user_id,not_after\) values\(expired_login,guest,t-interval '1 minute'\)/);
 assert.match(section,/expired_login[\s\S]*'unavailable'[\s\S]*'already_stored'[\s\S]*'stale'[\s\S]*'Sandbox'[\s\S]*'rejected'/);
 assert.match(section,/remaining' is distinct from '0'[\s\S]*'limit_reached'[\s\S]*'upgrade_required'/);
 assert.match(section,/count\(distinct user_id\) from public.ask_messages[\s\S]*from public.memories[\s\S]*errcode='P7143'[\s\S]*exception when sqlstate 'P7143'[\s\S]*is distinct from house/);
});

const eligibility=readFileSync(new URL('staging-eligibility-trial.sql',import.meta.url),'utf8');
test('eligibility trial uses only the staging guards and synthetic membership pair',()=>{
 const slice=s=>s.slice(s.indexOf(' if (select encode'),s.indexOf(' if (select count(*) from billing_candidate.usage_limits'));
 assert.ok(slice(eligibility).startsWith(slice(trial)));
 assert.match(eligibility,/review eligibility triggers/);
 assert.equal(eligibility.match(/foreach who in array array\[hm,gm\]/g)?.length,2);
 assert.equal(eligibility.match(/where membership_id=who and account_id in \(holder,guest\)/g)?.length,4);
 assert.match(eligibility,/where membership_id=gm and account_id=guest/);
 assert.equal(eligibility.match(/update billing_candidate\.family_adult_eligibility/g)?.length,5);
 assert.match(eligibility,/raise exception using errcode='P7142'[\s\S]*exception when sqlstate 'P7142'[\s\S]*baseline not restored/);
 assert.match(eligibility,/rollback;\s*$/);
 assert.doesNotMatch(eligibility,/\b(commit|delete|truncate|drop|alter|grant|create|execute)\b/i);
});
