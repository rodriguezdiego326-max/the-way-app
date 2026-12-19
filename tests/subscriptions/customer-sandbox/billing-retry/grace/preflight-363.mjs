// Assemble one read-only snapshot. No credentials, Apple calls, schedule,
// renewal switches, device actions or billing RPCs that consume proofs.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const {next}=JSON.parse(read('grace-rehearsal-363.json'));
const day=86400000;
const original=Date.parse(next.suggestedAfterUTC);
assert.equal(original-Date.parse(next.verifiedSandboxOptInUTC),day);
// Owner's saved settings overview showed Only Paid-to-Paid Renewals and
// Sandbox only. Receipt of the screenshot bounds the save from above.
// This is a conservative scheduling check, never evidence of live grace.
const paidRenewalsObserved=Date.parse('2026-12-19T13:45:44Z');
const cutoff=Math.max(original,paidRenewalsObserved+day);
export const earliest=new Date(Math.ceil(cutoff/60000)*60000).toISOString();
function projection(name){
 const parts=read(name+'.sql').replace(/--[^\n]*/g,'').trim().split(';').map(p=>p.trim());
 assert.equal(parts.length,4);
 assert.equal(parts[0],'begin read only');
 assert.match(parts[1],/^(select|with)\s/i);
 assert.equal(parts[2],'rollback');
 assert.equal(parts[3],'');
 return parts[1];
}
export const preflight=`begin read only;
with controls as (${projection('verify')}),
timeline as (${projection('history')}),
latest_period as (${projection('observe')}),
schedule as (select statement_timestamp() checked_at,timestamptz '${earliest}' earliest)
select s.checked_at,s.earliest,h.receipts,h.unexpired_receipts,h.pairing,
 p.observation,p.purchased_at,p.paid_end,p.signed_deadline,
 case
 when (v.scoped_routines and v.private_table and v.private_reader and v.isolated
  and v.windows=0 and v.status_hash='c0b74c52d95818c8553f32fb0ffa54a1' and h.isolated
  and h.receipts=v.receipts) is not true then 'stop_check_controls'
 when s.checked_at<s.earliest then 'wait_for_window'
 when h.receipts=0 then 'no_paid_period'
 when (p.isolated and p.family_product and p.receipts=h.receipts) is not true then 'stop_check_scope'
 when p.invalidated or p.adverse_event or h.unexpired_with_refund>0 then 'exclude_refunded_or_revoked'
 when h.pairing<>'paired_history' or h.recovery_proofs_pending<>0 then 'review_history'
 when p.observation='signed_grace_active' then 'follow_existing_grace'
 when h.unexpired_receipts=0 then 'no_paid_period'
 when h.unexpired_receipts=1 and p.observation='before_paid_end'
  and p.purchased_at>=s.earliest and p.purchased_at<=s.checked_at and p.paid_end>s.checked_at
  and p.signed_deadline is null then 'compare_with_device_and_apple_settings'
 else 'review_period' end as next_check
from controls v cross join timeline h cross join schedule s left join latest_period p on true;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(preflight);
