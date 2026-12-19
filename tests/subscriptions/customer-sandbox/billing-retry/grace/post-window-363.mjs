// One read-only snapshot of Build 363, including the regular account's
// actual paid status. Never consume recovery proofs or open checkout.
import {readFileSync} from 'node:fs';
import {preflight,earliest} from './preflight-363.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const parts=preflight.trim().split(';').map(s=>s.trim());
assert.equal(parts.length,4);
assert.equal(parts[0],'begin read only');
assert.equal(parts[2],'rollback');
assert.equal(parts[3],'');
export const report=`begin read only;
set local search_path=pg_catalog;
set local statement_timeout='5s';
with baseline as (
${parts[1]}
), fixture as (
 select account_id from billing_candidate.staging_sandbox_membership_fixture
 where singleton and (select next_check from baseline) in
 ('exclude_refunded_or_revoked','compare_with_device_and_apple_settings','follow_existing_grace')
 and (select count(*) from billing_candidate.staging_sandbox_membership_fixture where singleton)=1
), reading as materialized (
 select public.billing_customer_sandbox(f.account_id,s.id,null) as state,
   billing_candidate.family_grace_deadline(f.account_id) as effective_deadline
 from fixture f join auth.sessions s on s.user_id=f.account_id
 where billing_candidate.check_active_session(f.account_id,s.id) is true
 order by s.created_at desc limit 1
)
select to_jsonb(b) as preflight,
 (select count(*)=1 and bool_and(t.invalidated and e.refunded)
  from billing_candidate.customer_sandbox_receipts t join fixture f using(account_id)
  cross join lateral (
    select count(*)=1 and bool_and(i.notification_type='REFUND') as refunded
    from billing_candidate.notification_inbox i
    where i.environment='Sandbox' and i.kind='reconcile' and i.original_transaction_id=t.original_id
      and i.transaction_id=t.transaction_id and i.notification_type in ('REFUND','REFUND_REVERSED','REVOKE')
  ) e where t.purchased_at=b.purchased_at) as refund_confirmed,
 r.state->>'status' as service_status, r.state->>'plan' as paid_plan,
 (r.state->'checkoutEnabled')='false'::jsonb as paused,
 (r.state->>'expiresAt')::timestamptz as service_end, r.effective_deadline,
 (select count(*) from billing_candidate.customer_sandbox_receipts
   where purchased_at>=b.earliest) as since_window
from baseline b left join reading r on true;
rollback;
`;
// A result never authorizes checkout, a new purchase or a tester change.
// The prior preflight stays intact as the only valid period tracker input.
function time(value){
 return typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)?
  Date.parse(value):NaN;
}
export function compare(row){
 const b=row?.preflight;
 if(!b||b.next_check==='stop_check_controls'||b.next_check==='stop_check_scope')return 'review_controls_or_login';
 const now=time(b.checked_at),start=time(b.earliest),end=time(b.paid_end);
 if(!Number.isFinite(now)||start!==time(earliest))return 'review_time';
 if(now<start||b.next_check==='wait_for_window')return 'wait';
 if(!['follow_existing_grace','exclude_refunded_or_revoked','compare_with_device_and_apple_settings'].includes(b.next_check))return 'follow_preflight_stop';
 if(row.paused!==true||row.service_status!=='available')return 'review_controls_or_login';
 const paid=time(b.purchased_at);
 if(!(paid<=now&&paid<end))return 'review_time';
 if(b.pairing!=='paired_history'||!Number.isSafeInteger(b.receipts)||b.receipts<1||
    !Number.isSafeInteger(row.since_window)||row.since_window<0||row.since_window>b.receipts)
   return 'review_history';
 if(b.next_check==='follow_existing_grace'){
  const deadline=time(row.effective_deadline);
  return row.refund_confirmed===false&&b.observation==='signed_grace_active'&&b.unexpired_receipts===0&&end<=now&&deadline>now&&time(b.signed_deadline)===deadline?
   'follow_signed_grace_separately':'review_grace';
 }
 if(b.signed_deadline!==null||row.effective_deadline!==null)return 'review_grace';
 if(b.next_check==='exclude_refunded_or_revoked'){
  return row.refund_confirmed===true&&b.observation==='stop_controls_or_product'&&end<start&&row.since_window===0&&
   row.paid_plan==='free'&&row.service_end===null&&b.unexpired_receipts===0?
    'old_period_excluded_compare_free_on_phone':'review_refund';
 }
 if(b.next_check==='compare_with_device_and_apple_settings'){
  return row.refund_confirmed===false&&row.since_window>=1&&b.observation==='before_paid_end'&&paid>=start&&paid<=now&&
   b.unexpired_receipts===1&&end>now&&row.paid_plan==='family'&&time(row.service_end)===end?
    'compare_phone_and_apple_configuration':'review_current_period';
 }
 return 'follow_preflight_stop';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length===2)process.stdout.write(report);
 else if(process.argv.length===3&&process.argv[2]==='--compare'){
  try{console.log(compare(JSON.parse(readFileSync(0,'utf8'))))}
  catch{console.error('Expected one JSON object');process.exitCode=1}
 }else throw Error('Use no argument or --compare');
}

