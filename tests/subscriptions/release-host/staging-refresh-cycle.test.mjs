import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkCycle,trial} from './staging-refresh-cycle.mjs';

function events(){
  return [null,'REFRESH_JOBS_READY',null,'REFRESH_LEASE_EXPIRED',null].map((code,i)=>({
    checked_at:'2026-12-19T00:00:00Z', issue_codes:code?[code]:[], state:code?'ALERT':'QUIET',
    staging_status:'MATCHED', staging_plan:'free', new_refresh_reviews:0,
    new_notification_reviews:0, overdue_unbound_periods:0,
    queue_counts:{refresh_ready:Number(i===1),refresh_expired_leases:Number(i===3),
      refresh_review:0,notification_quarantine:0,notification_ready:0,notification_expired_leases:0,
      stale_active_lineages:0,billing_enabled:false}
  }));
}
test('drill is scoped to a closed, idle staging snapshot with two layers of rollback',()=>{
  assert.match(trial,/^begin isolation level repeatable read;/);
  assert.match(trial,/unexpected staging fingerprint[\s\S]*?release_enabled\(\) is not false[\s\S]*?worker permissions[\s\S]*?insert into/);
  assert.match(trial,/discard synthetic refresh[\s\S]*?exception when sqlstate 'P7197'[\s\S]*?rollback;\s*$/);
  assert.doesNotMatch(trial,/\b(commit|delete|drop|truncate|grant)\b/i);
  const edits=trial.match(/update billing_candidate[^;]+;/gi);
  assert.equal(edits.length,2);
  for(const edit of edits) assert.match(edit,/where original_transaction_id=original/);
});
test('only the expected ordered queue, retry, expiry and recovery pass',()=>{
  assert.deepEqual(checkCycle(events()),['QUIET','REFRESH_JOBS_READY','QUIET','REFRESH_LEASE_EXPIRED','QUIET']);
  for (const mutate of [e=>e.pop(),e=>e.reverse(),e=>e[1].queue_counts.refresh_ready++,
    e=>e[3].queue_counts.billing_enabled=true,e=>e[2].staging_plan='family',
    e=>e[4].checked_at='2026-12-20T00:00:00Z',e=>e[1].state='QUIET',e=>e[4].queue_counts.refresh_review++]){
    const rows=events();mutate(rows);assert.throws(()=>checkCycle(rows));
  }
});
