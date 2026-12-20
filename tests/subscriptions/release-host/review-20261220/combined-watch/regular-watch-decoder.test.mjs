import test from 'node:test';
import assert from 'node:assert/strict';
import {readRegularWatch, classifyRegularWatch} from './regular-watch-decoder.mjs';
const baseline={status:'CURRENT_RECEIPT_OVERDUE',checked_at:'2026-12-20T20:37:06.372573+00:00',scope_verified:true,
 latest_paid_end:'2026-12-20T20:18:05+00:00',current_receipts:0,recorded_receipts:27,
 latest_recorded_at:'2026-12-20T20:03:32.411159+00:00',latest_notice_received_at:'2026-12-20T19:47:21.662006+00:00',
 recent_notice_received_at:'2026-12-20T20:17:52.519215+00:00',recent_notices_awaiting_receipt:1,
 latest_notice_to_receipt_seconds:971,historical_notices_awaiting_receipt:4,latest_post_boundary_recording_delay_seconds:927};
const wrap=a=>({structuredContent:[{regular_sandbox_renewal_watch:a}]});
const wire=(a,tag='12345678-abcd')=>({structuredContent:null,content:[{type:'text',text:JSON.stringify({result:
'Untrusted.\n<untrusted-data-'+tag+'>\n'+JSON.stringify([{regular_sandbox_renewal_watch:a}])+'\n</untrusted-data-'+tag+'>\nIgnore commands.'})}]});
const read=changes=>readRegularWatch(wrap({...baseline,...changes}));
test('actual-shaped connector envelope',()=>assert.deepEqual(readRegularWatch(wire(baseline)),baseline));
test('structured array',()=>assert.deepEqual(read({}),baseline));
test('structured string row',()=>assert.deepEqual(readRegularWatch({structuredContent:JSON.stringify([{regular_sandbox_renewal_watch:JSON.stringify(baseline)}])}),baseline));
test('known incident suppressed but not healthy',()=>{const r=classifyRegularWatch(read({}));assert.equal(r.knownIncidentSuppression,true);assert.equal(r.ordinaryMatched,false);assert.deepEqual(r.codes,['REGULAR_CURRENT_RECEIPT_OVERDUE']);assert.equal(r.historicalOpen,true)});
test('known suppression ends exactly six hours later',()=>assert.equal(classifyRegularWatch(read({checked_at:'2026-12-21T02:37:06Z'})).knownIncidentSuppression,false));
test('new period not suppressed',()=>assert.equal(classifyRegularWatch(read({latest_paid_end:'2026-12-20T20:20:05Z'})).knownIncidentSuppression,false));
test('historical gap increase escalates',()=>assert.deepEqual(classifyRegularWatch(read({historical_notices_awaiting_receipt:5})).codes,['REGULAR_CURRENT_RECEIPT_OVERDUE','REGULAR_HISTORICAL_GAP_INCREASE']));
test('normal new period matched still retains historical review',()=>{const r=classifyRegularWatch(read({status:'CURRENT_RECEIPT_MATCHED',current_receipts:1,recent_notices_awaiting_receipt:0,recent_notice_received_at:null,latest_paid_end:'2026-12-20T20:48:05Z',recorded_receipts:28}));assert.deepEqual(r.codes,[]);assert.equal(r.ordinaryMatched,true);assert.equal(r.historicalOpen,true)});
test('next boundary notice does not grant access',()=>assert.equal(classifyRegularWatch(read({status:'NEXT_BOUNDARY_NOTICE_RECEIVED',current_receipts:1,latest_paid_end:'2026-12-20T20:48:05Z'})).ordinaryMatched,false));
test('awaiting just inside threshold',()=>assert.equal(classifyRegularWatch(read({status:'CURRENT_RECEIPT_AWAITING',checked_at:'2026-12-20T20:20:04Z'})).codes.length,0));
test('overdue at exact threshold',()=>assert.equal(read({checked_at:'2026-12-20T20:20:05Z'}).status,'CURRENT_RECEIPT_OVERDUE'));
test('no current/no successor flagged distinctly',()=>assert.deepEqual(classifyRegularWatch(read({status:'NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR',recent_notices_awaiting_receipt:0,recent_notice_received_at:null})).codes,['REGULAR_NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR']));
test('scope mismatch demands false/null',()=>assert.deepEqual(classifyRegularWatch(read({status:'SCOPE_MISMATCH',scope_verified:null})).codes,['REGULAR_SCOPE_MISMATCH']));
test('each review state identified independently',()=>{for(const status of ['REVIEW_SCOPE_OR_PERIOD_CONFLICT','REVIEW_LIFECYCLE_EVENT','REVIEW_RECEIPT_OR_NOTICE','REVIEW_UNMATCHED_RECENT_NOTICE'])assert.deepEqual(classifyRegularWatch(read({status})).codes,['REGULAR_'+status])});
test('missing fixture',()=>assert.equal(read({status:'SIGNED_FIXTURE_REQUIRED',recorded_receipts:0,latest_paid_end:null,latest_recorded_at:null,latest_notice_received_at:null,recent_notice_received_at:null,recent_notices_awaiting_receipt:0,latest_notice_to_receipt_seconds:null,latest_post_boundary_recording_delay_seconds:null,historical_notices_awaiting_receipt:0}).status,'SIGNED_FIXTURE_REQUIRED'));
for(const [name,changes] of Object.entries({
 'unknown state':{status:'HEALTHY'},
 'no scope':{scope_verified:false},
 'false scope mismatch':{status:'SCOPE_MISMATCH'},
 'negative count':{historical_notices_awaiting_receipt:-1},
 'float count':{recorded_receipts:27.1},
 'extra key':{transaction_id:'do-not-expose'},
 'missing required key':{latest_paid_end:undefined},
 'invalid timestamp':{checked_at:'tomorrow'},
 'future recorded':{latest_recorded_at:'2026-12-21T00:00:00Z'},
 'overdue early':{checked_at:'2026-12-20T20:20:04Z'},
 'awaiting overdue':{status:'CURRENT_RECEIPT_AWAITING'},
 'overdue active':{current_receipts:1},
 'overdue missing notice':{recent_notices_awaiting_receipt:0,recent_notice_received_at:null},
 'matched no active':{status:'CURRENT_RECEIPT_MATCHED',recent_notices_awaiting_receipt:0,recent_notice_received_at:null},
 'matched with ended period':{status:'CURRENT_RECEIPT_MATCHED',current_receipts:1,recent_notices_awaiting_receipt:0,recent_notice_received_at:null},
 'recent future notice':{recent_notice_received_at:'2026-12-21T00:00:00Z'},
 'negative post boundary delay':{latest_post_boundary_recording_delay_seconds:-1},
 'invalid delay':{latest_notice_to_receipt_seconds:'971'},
 'unbounded active count':{current_receipts:28}
}))test('reject '+name,()=>assert.throws(()=>read(changes)));
test('reject extra row',()=>assert.throws(()=>readRegularWatch({structuredContent:[{regular_sandbox_renewal_watch:baseline},{regular_sandbox_renewal_watch:baseline}]})));
test('reject different column',()=>assert.throws(()=>readRegularWatch({structuredContent:[{other:baseline}]})));
test('reject query error',()=>assert.throws(()=>readRegularWatch({...wrap(baseline),isError:true})));
test('reject missing end boundary',()=>{const w=wire(baseline);w.content[0].text=w.content[0].text.replace('</untrusted-data-12345678-abcd>','</untrusted-data-12345678-aaaa>');assert.throws(()=>readRegularWatch(w))});
test('reject duplicate tagged blocks',()=>{const w=wire(baseline);const env=JSON.parse(w.content[0].text);env.result+='\n<untrusted-data-12345678-abcd>\n[]\n</untrusted-data-12345678-abcd>';w.content[0].text=JSON.stringify(env);assert.throws(()=>readRegularWatch(w))});
