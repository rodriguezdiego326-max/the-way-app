import assert from 'node:assert/strict';
import {calls,rehearsal} from './export-guard.mjs';
export function testExportGuard(sql,A,C){
 for(const id of [A,C])assert.match(id,/^[0-9a-f-]{36}$/);
 const login=id=>`
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','exp',
    extract(epoch from now()+interval '1 hour'),'sub','${id}','session_id',
    (select id from auth.sessions where user_id='${id}' limit 1))::text,true);
  set local role authenticated;`;
 const result=sql(`begin;set local lock_timeout='2s';
 do $test$
 declare sid uuid:=(select id from auth.sessions where user_id='${A}' limit 1);
 begin
  ${rehearsal}
  ${login(A)}
  ${calls(false)}
  reset role;
  set local role service_role;
  if public.delete_account_for_session_v1('${A}',sid,'unknown',gen_random_uuid()) is not true
   then raise exception 'missing simulated closure'; end if;
  reset role;
  if not exists(select from auth.sessions where id=sid and user_id='${A}')
    or not exists(select from account_closure.pending_auth where account_id='${A}')
    then raise exception 'not pending'; end if;
  ${login(A)}
  ${calls(true)}
  reset role;
  ${login(C)}
  ${calls(false)}
  reset role;
 end $test$;
 select count(*) from public.profiles;
 rollback;`);
 assert.equal(result,'2');
 assert.equal(sql('select count(*) from public.profiles'),'3');
 console.log('PASS six active exports, six pending Auth denials, six survivor exports and closure rollback');
}
