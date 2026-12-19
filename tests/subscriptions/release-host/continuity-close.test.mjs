import {test} from 'node:test';
import assert from 'node:assert/strict';
import {packet} from './continuity-packet.mjs';
const build=()=>packet({sha:'0'.repeat(40),branch:'codex/staging-continuity-run-363-5',run:'3',expires:1});
const file=name=>build().find(f=>f.name===name).content;
test('only the job-bound gateway may receive a request',()=>{
 const listeners=build().filter(f=>f.content.includes('Deno.serve(')).map(f=>f.name);
 assert.deepEqual(listeners,['index.ts']);
 const handler=file('close-handler.ts');
 assert.doesNotMatch(handler,/createClient|SERVICE_ROLE_KEY/);
 assert.match(handler,/!await verifyActive/);
 assert.match(handler,/admin\.auth\.getUser\(token\)/);
});
test('the partial fixture cleanup cannot install or invoke the absent customer procedure',()=>{
 const subset=file('closure-subset.ts');
 assert.doesNotMatch(subset,/create function|drop table|truncate|auth\.users|public\.delete_account_data|account_deletion_audit/i);
 const adapter=file('continuity-close.ts');
 assert.match(adapter,/billing_candidate\.check_active_session/);
 assert.match(adapter,/raw_app_meta_data->>'solapath_run'/);
 assert.match(adapter,/args.p_user_id===a.id/);
 assert.match(adapter,/await owned\(\);await dispose\(a.id\)/);
 assert.doesNotMatch(adapter,/admin\.auth\.admin\.(deleteUser|updateUserById)/);
});
