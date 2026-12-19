import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

export function verifyClosedAsk(sql,account,first,second,peer,other){
 const proposal=readFileSync(new URL('./ask-profile.sql',import.meta.url),'utf8');
 const read=(u,s)=>`public.billing_session_ask_allowance('${u}','${s}',false)`;
 const reserve=(u,s)=>`public.billing_reserve_session_ask('${u}','${s}',false,false)`;
 // The local Free fixture allows exactly two uses across both logins.
 assert.equal(sql("select daily_ask from billing_candidate.usage_limits where plan='free'"),'2');
 for(const guarded of [false,true]){
  const result=sql(`begin;set local lock_timeout='3s';
   ${guarded?proposal:''}
   set local role service_role;
   select ${read(account,first)} is not null,${reserve(account,first)};
   reset role;
   delete from public.profiles where id='${account}';
   select count(*) from auth.sessions where user_id='${account}' and id in ('${first}','${second}');
   set local role service_role;
   select ${read(account,first)} is null,${read(account,second)} is null,
    ${reserve(account,first)},${reserve(account,second)};
   select ${read(peer,other)} is not null,${reserve(peer,other)};
   reset role;
   select coalesce(sum(used),0) from billing_candidate.daily_usage where account_id='${account}';
   rollback;`);
  assert.equal(result,guarded?'t|allowed\n2\nt|t|unavailable|unavailable\nt|allowed\n1':
   't|allowed\n2\nf|f|allowed|limit_reached\nt|allowed\n2');
  assert.equal(sql(`select count(*) from public.profiles where id='${account}'`),'1');
 }
 console.log('PASS Ask read and reserve during pending Auth removal: baseline spent last use after closure, candidate denied both, usage preserved and peer unaffected');
}
