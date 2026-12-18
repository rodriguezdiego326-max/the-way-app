// Two actual PostgreSQL backends. Keep the first transaction open until
// pg_blocking_pids confirms the second is waiting for that exact transaction.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';

export function checkFamilyConcurrency({query,psql,options}){
 let sequence=0;
 async function hold(first,second,rollback=false){
  const client=spawn('psql',psql,options);
  const lines=createInterface({input:client.stdout})[Symbol.asyncIterator]();
  const next=async()=>{const line=await lines.next();assert.ok(!line.done);return JSON.parse(line.value)};
  let waiter;
  try{
   client.stdin.write('begin; select pg_backend_pid();\n'+first+';\n');
   const pid=await next();
   assert.ok(Number.isInteger(pid));
   assert.equal(await next(),true);
   waiter=query(second);
   const deadline=Date.now()+5500;
   while(true){
    const [blocked]=await Promise.race([
     query(`select to_jsonb(exists(select from pg_stat_activity where datname=current_database()
      and ${pid}=any(pg_blocking_pids(pid)))) item`),
     waiter.then(()=>{throw Error('expected a competing transaction to wait')})
    ]);
    if(blocked)break;
    assert.ok(Date.now()<deadline,'contender did not wait on the expected lock');
    await delay(15);
   }
   client.stdin.write((rollback?'rollback':'commit')+'; select to_jsonb(true);\n');
   assert.equal(await next(),true);
   return await waiter;
  }finally{
   client.stdin.end();
   await waiter?.catch(()=>{});
  }
 }

 async function household(){
  const [owner,adult,peer,family,a,b,c,sid]=Array.from({length:8},()=>crypto.randomUUID());
  const original=84000+(++sequence);
  await query(`update billing_candidate.purchase_binding_config set enabled=true;
   insert into auth.users(id) values ('${owner}'),('${adult}'),('${peer}');
   insert into public.profiles(id) values ('${owner}'),('${adult}'),('${peer}');
   insert into auth.sessions(id,user_id) values ('${sid}','${adult}');
   insert into public.family_account_memberships values ('${a}','${family}','${owner}','OWNER'),
    ('${b}','${family}','${adult}','ADULT'),('${c}','${family}','${peer}','ADULT');
   insert into billing_candidate.family_adult_eligibility(membership_id,account_id,expires_at)
    select id,profile_id,now()+interval '1 day' from public.family_account_memberships where family_profile_id='${family}';
   insert into billing_candidate.adult_review_requests(membership_id,account_id,state) values ('${b}','${adult}','approved')`);
  const service=expression=>`set role service_role; select to_jsonb(${expression}) item`;
  assert.deepEqual(await query(service(`public.billing_bind_purchase('${original}','${owner}','${original+1000}',now(),now()-interval '1 second',
    'com.rfgforge.solapath.family.monthly',now()+interval '1 day')`)),['stored']);
  const invite=id=>`public.billing_invite_family_seat('${owner}','${family}','${id}')`;
  const state=()=>query(`select jsonb_build_array(state,recipient_id='${adult}',billing_candidate.resolve_shared_family('${adult}') is not null) item
     from billing_candidate.family_seats where purchaser_id='${owner}'`);
  async function invitation(){
   const [id]=await query(service(invite(adult)));
   assert.match(id,/^[a-f0-9-]{36}$/);
   return {
    accept:service(`public.billing_accept_family_seat('${adult}','${id}')`),
    cancel:service(`public.billing_revoke_family_seat('${owner}','${id}')`),
    leave:`delete from public.family_account_memberships where id='${b}' returning to_jsonb(true)`,
    withdraw:`set role authenticated; set request.jwt.claim.sub='${adult}';set request.jwt.claims='{"session_id":"${sid}"}';
      select to_jsonb(public.withdraw_family_adult_review('${b}')) item`
   };
  }
  return {state,invitation,first:service(invite(adult)+' is not null'),second:service(invite(peer)+' is not null')};
 }
 for(const rollback of [false,true]){
  test('Family competing invitations allocate one seat when the first '+(rollback?'rolls back':'commits'),async()=>{
   const h=await household();
   assert.deepEqual(await hold(h.first,h.second,rollback),[rollback]);
   assert.deepEqual(await h.state(),[['pending',!rollback,false]]);
  });
 }
 for(const [first,second,rollback,result,accepted] of [
  ['accept','accept',false,false,true],
  ['cancel','accept',false,false,false],
  ['leave','accept',false,false,false],
  ['withdraw','accept',false,false,false],
  ['accept','leave',false,true,false],
  ['accept','withdraw',false,true,false],
  ['leave','accept',true,true,true],
  ['cancel','accept',true,true,true],
 ]){
  test('Family '+first+' '+(rollback?'rolls back':'commits')+' while '+second+' waits',async()=>{
   const h=await household(),commands=await h.invitation();
   assert.deepEqual(await hold(commands[first],commands[second],rollback),[result]);
   assert.deepEqual(await h.state(),[[accepted?'accepted':'revoked',true,accepted]]);
  });
 }
}
