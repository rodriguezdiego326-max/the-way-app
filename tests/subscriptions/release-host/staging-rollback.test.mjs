import assert from 'node:assert/strict';
import {test} from 'node:test';
import {rehearsal as chat} from './staging-chat-memory.mjs';
import {rehearsal as notices} from './staging-notification-cycle.mjs';
import {monitorSelect} from './staging-refresh-cycle.mjs';

for (const [label,sql,code] of [['chat',chat,'P7794'],['notices',notices,'P7796']]){
 test(label+' has an isolated snapshot, staging guards and nested rollback',()=>{
  assert.match(sql,/^begin isolation level repeatable read;/);
  assert.match(sql,/unexpected staging fingerprint[\s\S]+pg_try_advisory_xact_lock[\s\S]+release_enabled\(\) is not false[\s\S]+customer_sandbox_window/);
  assert.match(sql,/rollback;\s*$/);
  assert.doesNotMatch(sql,/\b(commit|drop|truncate|net\.http_post|http_request)\b/i);
  assert.equal(sql.split("'"+code+"'").length,3);
  assert.ok(sql.indexOf('raise exception using errcode')<sql.indexOf('exception when sqlstate'));
 });
}
test('chat uses a nonprivileged actor and confirms reversal',()=>{
 assert.match(chat,/set local role authenticated;[\s\S]*row_security_active[\s\S]*reset role;/);
 assert.ok(chat.includes('security invoker'));
 assert.match(chat,/discard rehearsal[\s\S]*start_ask_chat_v1[\s\S]*has_any_column_privilege/);
});
test('notice test uses unchanged operator SQL before and after rollback',()=>{
 assert.equal(notices.split(monitorSelect).length,3);
 assert.doesNotMatch(notices,/\bdelete from\b|update billing_candidate\.purchase_binding_config/i);
 for(const edit of notices.match(/update billing_candidate\.notification_inbox[^;]*;/gi))assert.match(edit,/where notification_id=item/);
});
