// Rollback only. Compare the installed service with session-private copies.
// Run as the trial operator. This comparison cannot qualify service grants.
import {query as rehearsal} from './staging-closure-trial.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const proposal=readFileSync(new URL('./customer-closure/ask-profile.sql',import.meta.url),'utf8');
assert.equal(createHash('sha256').update(proposal).digest('hex'),'c132d43bc72948d5837986cdc0adbe94ca38739f346eea71a0e1bcc82e3d0821');
const functions=proposal.slice(proposal.indexOf('create or replace function'))
 .replaceAll('create or replace function billing_candidate.','create function pg_temp.')
 .replaceAll('security definer','security invoker');
assert.equal((functions.match(/create function pg_temp\./g)||[]).length,2);
assert.doesNotMatch(functions,/security definer|create or replace|grant execute/i);
const marks=['do $trial$','    -- First abort','    -- Measure the service'];
for(const m of marks)assert.equal(rehearsal.split(m).length,2);
export const query=rehearsal.replace(marks[0],()=>functions+'\n'+marks[0])
 .replace(marks[1],()=>`    if pg_temp.session_ask_allowance(holder,hs,false)->>'remaining' is distinct from '50'
       or pg_temp.session_ask_allowance(guest,gs,false)->>'remaining' is distinct from '44'
       or pg_temp.reserve_session_ask(holder,gs,false,false) is distinct from 'unavailable'
      then raise exception 'active balance or cross-login mismatch'; end if;
    if pg_temp.reserve_session_ask(holder,hs,false,false) is distinct from 'allowed'
      then raise exception 'active holder refused'; end if;
    `+marks[1])
 .replace(marks[2],()=>`    if pg_temp.session_ask_allowance(holder,hs,false) is not null
      or pg_temp.reserve_session_ask(holder,hs,false,false) is distinct from 'unavailable'
      or pg_temp.reserve_session_ask(holder,hs,true,true) is distinct from 'unavailable'
      or pg_temp.session_ask_allowance(guest,gs,false) is distinct from a
      or pg_temp.session_ask_allowance(guest,gs2,false) is distinct from a
      or pg_temp.reserve_session_ask(guest,gs2,false,false) is distinct from 'limit_reached'
      or (select used from billing_candidate.daily_usage where account_id=holder and day_utc=d and feature='ask') is distinct from 1
      then raise exception 'pending account or survivor balance mismatch'; end if;
    report:=report||'{"temporary_guard_denied":true,"holder_usage_unchanged":true,"two_survivor_logins_capped":true}';
    `+marks[2]);
assert.ok(query.trim().endsWith('rollback;'));
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(query);
