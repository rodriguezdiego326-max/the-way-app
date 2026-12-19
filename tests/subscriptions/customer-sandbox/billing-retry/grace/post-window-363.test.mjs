import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {earliest,preflight} from './preflight-363.mjs';
import {compare,report} from './post-window-363.mjs';

const at=minutes=>new Date(Date.parse(earliest)+minutes*60000).toISOString();
const old={
 preflight:{earliest,checked_at:at(10),purchased_at:at(-60),paid_end:at(-30),signed_deadline:null,
  pairing:'paired_history',receipts:5,unexpired_receipts:0,
  observation:'stop_controls_or_product',next_check:'exclude_refunded_or_revoked'},
 refund_confirmed:true,service_status:'available',paused:true,paid_plan:'free',
 service_end:null,effective_deadline:null,since_window:0
};
const fresh={...old,paid_plan:'family',service_end:at(30),since_window:1,refund_confirmed:false,
 preflight:{...old.preflight,purchased_at:at(0),paid_end:at(30),unexpired_receipts:1,
  observation:'before_paid_end',next_check:'compare_with_device_and_apple_settings'}};
const change=(row,p)=>({...row,preflight:{...row.preflight,...p}});
test('uses the reviewed projection and a proof-free read under rollback',()=>{
 assert.ok(report.includes(preflight.split(';')[1].trim()));
 assert.match(report,/^begin read only;[\s\S]*rollback;\s*$/);
 assert.doesNotMatch(report,/\b(insert|update|delete|truncate|alter|drop|grant|revoke)\s+(into|from|on|table|public\.|billing_candidate\.)/i);
 assert.match(report,/public\.billing_customer_sandbox\(f.account_id,s.id,null\)/);
 assert.match(report,/check_active_session\(f.account_id,s.id\) is true/);
 assert.match(report,/i.original_transaction_id=t.original_id[\s\S]*i.transaction_id=t.transaction_id/);
});
test('Free comparison requires an invalidated old refund and no new period',()=>{
 assert.equal(compare(old),'old_period_excluded_compare_free_on_phone');
 for(const patch of [{refund_confirmed:false},{paid_plan:'family'},{service_end:at(-1)},{since_window:1}])
  assert.equal(compare({...old,...patch}),'review_refund');
 for(const patch of [{observation:'stop_refund_or_revocation'},{unexpired_receipts:1},{paid_end:earliest}])
  assert.equal(compare(change(old,patch)),'review_refund');
});
test('current receipt requires matching Family service and matching end',()=>{
 assert.equal(compare(fresh),'compare_phone_and_apple_configuration');
 for(const patch of [{service_end:null},{service_end:'invalid'},{service_end:at(29)},{paid_plan:'free'},
  {since_window:0},{refund_confirmed:true}])assert.equal(compare({...fresh,...patch}),'review_current_period');
 for(const patch of [{observation:'ambiguous'},{unexpired_receipts:2},{purchased_at:at(-1)},{checked_at:at(30)}])
  assert.equal(compare(change(fresh,patch)),'review_current_period');
});
test('closed controls, sessions, timing and history take priority',()=>{
 for(const patch of [{paused:false},{service_status:null},{paused:null}])
  assert.equal(compare({...old,...patch}),'review_controls_or_login');
 for(const next_check of ['stop_check_controls','stop_check_scope'])
  assert.equal(compare(change(old,{next_check})),'review_controls_or_login');
 assert.equal(compare(change(old,{checked_at:at(-1)})),'wait');
 for(const patch of [{checked_at:null},{earliest:at(-1)},{paid_end:0},{purchased_at:at(11)}])
  assert.equal(compare(change(fresh,patch)),'review_time');
 assert.equal(compare(change(old,{pairing:'ambiguous'})),'review_history');
 assert.equal(compare({...old,since_window:6}),'review_history');
 assert.equal(compare(change(old,{next_check:'review_period'})),'follow_preflight_stop');
});
test('never infer grace from a paid reader, a missing deadline or elapsed grace',()=>{
 const grace={...change(old,{next_check:'follow_existing_grace',observation:'signed_grace_active',
  signed_deadline:at(20)}),refund_confirmed:false,effective_deadline:at(20)};
 assert.equal(compare(grace),'follow_signed_grace_separately');
 for(const v of [change(grace,{checked_at:at(20)}),change(grace,{signed_deadline:null}),
  {...grace,effective_deadline:at(21)},{...old,effective_deadline:at(20)},change(fresh,{signed_deadline:at(21)})])
  assert.equal(compare(v),'review_grace');
});
test('comparison CLI returns only the decision and rejects malformed input',()=>{
 const run=input=>spawnSync(process.execPath,[fileURLToPath(new URL('./post-window-363.mjs',import.meta.url)),'--compare'],{input,encoding:'utf8'});
 const valid=run(JSON.stringify({...old,ignored:'private'}));
 assert.equal(valid.status,0);
 assert.equal(valid.stdout.trim(),compare(old));
 const invalid=run('private invalid input');
 assert.equal(invalid.status,1);
 assert.doesNotMatch(invalid.stderr+invalid.stdout,/private/);
});

test('the saved renewal change supersedes the original opt-in in every projection',()=>{
 assert.equal(earliest,'2026-12-20T13:46:00.000Z');
 assert.ok(report.includes(earliest));
 assert.equal(compare(change(old,{checked_at:'2026-12-20T13:45:59.999999Z'})),'wait');
 assert.equal(compare(change(old,{checked_at:earliest})),'old_period_excluded_compare_free_on_phone');
 assert.equal(compare(change(old,{earliest:'2026-12-19T10:53:00Z'})),'review_time');
 assert.equal(compare(change(fresh,{purchased_at:at(-1)})),'review_current_period');
});
