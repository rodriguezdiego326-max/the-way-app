// Read one prior preflight row on stdin. Emit only a read-only report.
// No credentials, transaction IDs, user IDs or signed strings are needed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {preflight} from './preflight-363.mjs';

function selectOnly(raw){
 const parts=raw.replace(/--[^\n]*/g,'').trim().split(';').map(s=>s.trim());
 assert.equal(parts.length,4);
 assert.equal(parts[0],'begin read only');
 assert.match(parts[1],/^with /);
 assert.equal(parts[2],'rollback');
 assert.equal(parts[3],'');
 return parts[1];
}
const current=selectOnly(preflight);
const follow=selectOnly(readFileSync(new URL('./follow-grace.sql',import.meta.url),'utf8'));
export function instant(input){
 assert.equal(typeof input,'string');
 assert.match(input,/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00(?::00)?)$/);
 const iso=input.replace(' ','T').replace(/\+00(?::00)?$/,'Z');
 const date=new Date(iso);
 assert.equal(date.toISOString().slice(0,19),iso.slice(0,19));
 return iso;
}
// Keep the six-digit precision of Postgres. Date.parse truncates fractional
// milliseconds and can otherwise accept a pin just before purchase.
export function micros(iso){
 const fraction=iso.match(/\.(\d+)Z$/)?.[1]??'';
 return BigInt(Date.parse(iso.slice(0,19)+'Z'))*1000000n+BigInt(fraction.padEnd(6,'0'));
}
export function trackPeriod(row){
 assert.equal(row.next_check,'compare_with_device_and_apple_settings');
 assert.equal(row.pairing,'paired_history');
 assert.equal(row.unexpired_receipts,1);
 assert.equal(row.observation,'before_paid_end');
 assert.equal(row.signed_deadline,null);
 const {receipts}=row;
 assert.ok(Number.isSafeInteger(receipts)&&receipts>0);
 const start=instant(row.purchased_at),end=instant(row.paid_end),checked=instant(row.checked_at);
 assert.ok(micros(start)<=micros(checked)&&micros(checked)<micros(end));
 return `begin read only;
with current_status as (${current}),
recovery as (${follow}),
baseline as (
 select timestamptz '${start}' as start_at,timestamptz '${end}' as end_at,
 timestamptz '${checked}' as pinned_at,${receipts}::bigint as initial_count
), pin as (
 select b.*, (select count(*)=1 and bool_and(not r.invalidated)
   from billing_candidate.customer_sandbox_receipts r
   join billing_candidate.staging_sandbox_membership_fixture a using(account_id)
   where a.singleton and r.product_id='com.rfgforge.solapath.family.monthly'
    and r.purchased_at=b.start_at and r.expires_at=b.end_at) as retained
 from baseline b
), comparison as (
select s.checked_at,b.end_at as original_paid_end,s.receipts,s.pairing,
 s.observation as latest_period,g.grace_end,g.observation as recovery_state,
 g.failure_seen,g.recovery_seen,g.recovery_signed,g.recorded_at as successor_recorded,g.purchased_at as successor_start,g.expires_at as successor_end,
 (select count(*) from billing_candidate.notification_inbox i
  join billing_candidate.customer_sandbox_receipts r on r.original_id=i.original_transaction_id and r.transaction_id=i.transaction_id
  join billing_candidate.staging_sandbox_membership_fixture a on a.account_id=r.account_id
  where a.singleton and r.purchased_at=b.start_at and r.expires_at=b.end_at
    and r.product_id='com.rfgforge.solapath.family.monthly' and i.environment='Sandbox'
    and i.kind='reconcile' and i.notification_type='GRACE_PERIOD_EXPIRED'
    and i.signed_at between g.grace_end and s.checked_at and i.received_at<=s.checked_at) as expiry_notices,
 case
 when s.next_check in ('stop_check_controls','stop_check_scope','wait_for_window')
    or s.checked_at<b.pinned_at or b.start_at<s.earliest then 'stop_controls_or_window'
 when b.retained is not true or s.next_check='exclude_refunded_or_revoked' then 'stop_invalid_period'
 when s.receipts not in (b.initial_count,b.initial_count+1) then 'review_period_count'
 when s.pairing<>'paired_history' or s.next_check='review_history' then 'review_history'
 when s.receipts=b.initial_count and (s.purchased_at,s.paid_end) is distinct from (b.start_at,b.end_at)
   then 'review_period_identity'
 when s.receipts=b.initial_count and s.next_check='compare_with_device_and_apple_settings'
   then 'paid_period_open'
 when s.receipts=b.initial_count and s.observation='retry_without_grace'
   then 'retry_without_grace'
 when g.prior_expiry is null or g.grace_end<=b.end_at or g.isolated is not true
   then 'no_matching_grace'
 when g.conflicting_end then 'review_expiry_timing'
 when g.failure_seen is null or g.failure_seen>=g.grace_end or g.failure_seen>s.checked_at
   then 'review_grace_delivery'
 when s.receipts=b.initial_count and g.observation='awaiting_recovery' and s.signed_deadline=g.grace_end
   and s.next_check='follow_existing_grace' and s.checked_at>=b.end_at and s.checked_at<g.grace_end
   then 'compare_family_in_grace'
 when s.receipts=b.initial_count and g.observation='awaiting_recovery' and s.signed_deadline=g.grace_end
   and s.observation in ('deadline_elapsed','grace_expiry_event') and s.checked_at>=g.grace_end
   then 'compare_free_at_deadline'
 when s.receipts=b.initial_count+1 and s.next_check='compare_with_device_and_apple_settings'
   and g.purchased_at=s.purchased_at and g.expires_at=s.paid_end and g.recovery_signed<=s.checked_at
   and g.recovery_seen<=s.checked_at and g.recorded_at<=s.checked_at
   and g.purchased_at>=b.end_at then case
    when g.observation='verified_successor_during_grace' and g.purchased_at<g.grace_end
      and g.recovery_signed<g.grace_end then 'compare_recovery_in_grace'
    when g.observation='verified_successor_after_grace' and g.purchased_at>=g.grace_end
      and g.recovery_signed>=g.grace_end then 'compare_late_recovery'
    else 'review_recovery_timing' end
 else 'review_period' end as device_comparison
from current_status s cross join pin b left join recovery g on g.prior_purchase=b.start_at and g.prior_expiry=b.end_at
)
select *,
 case device_comparison
  when 'compare_family_in_grace' then 'family'
  when 'compare_free_at_deadline' then 'free'
  when 'compare_recovery_in_grace' then 'family'
  when 'compare_late_recovery' then 'family' end as expected_automatic_plan,
 case
  when device_comparison='compare_family_in_grace' then greatest(original_paid_end,failure_seen)
  when device_comparison='compare_free_at_deadline' then grace_end
  when device_comparison in ('compare_recovery_in_grace','compare_late_recovery')
    then greatest(successor_start,recovery_signed,failure_seen,recovery_seen,successor_recorded) end as compare_from,
 case
  when device_comparison='compare_family_in_grace' then grace_end
  when device_comparison in ('compare_recovery_in_grace','compare_late_recovery')
    then successor_end end as compare_before
from comparison;
rollback;
`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const input=JSON.parse(readFileSync(0,'utf8'));
  if(Array.isArray(input))assert.equal(input.length,1);
  process.stdout.write(trackPeriod(Array.isArray(input)?input[0]:input));
 }catch{
  process.stderr.write('Expected one eligible, sanitized preflight row. No SQL generated.\n');
  process.exitCode=1;
 }
}
