// Staging V2 only. This module runs after a real invitation between two
// freshly created, run-marked Auth fixtures. Never accept an HTTP payload.
import postgres from 'npm:postgres@3.4.7';
import {exerciseAsk} from './continuity-ask.ts';
import {checkMemory} from './continuity-memory.ts';
import type {FixtureClient, PopulatedArgs} from './continuity-exercise.ts';
type PaidArgs=Omit<PopulatedArgs,'marker'|'read'>&{first:string;other:string;peer:string};
const expect=(ok:unknown)=>{if(!ok)throw Error('unexpected rehearsal result')};
const root='https://axlfbhiedcrefyffmfvs.supabase.co';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export async function populated({a,b,second,marker,familyId,ownerId,adultId,change,read,checks,progress}:PopulatedArgs){
 expect(Deno.env.get('SUPABASE_URL')===root);
 const ids=[a.id,b.id,familyId,ownerId,adultId,marker];
 expect(ids.every(x=>typeof x==='string'&&uuid.test(x))&&new Set(ids).size===ids.length);
 const sid=async(c:FixtureClient,id:string)=>{
  const result=await c.auth.getClaims();
  const claim=result.data?.claims;
  expect(!result.error&&claim?.sub===id&&claim.aal==='aal1'&&uuid.test(claim.session_id));
  return claim.session_id;
 };
 const first=await sid(a.c,a.id),other=await sid(second,a.id),peer=await sid(b.c,b.id);
 expect(new Set([first,other,peer]).size===3);
 progress('populated_connect');
 const sql=postgres(Deno.env.get('SUPABASE_DB_URL')!,{
   prepare:false,max:1,connect_timeout:8,idle_timeout:4,onnotice:()=>{}
 });
 const chat=crypto.randomUUID(),otherChat=crypto.randomUUID();
 try{
  progress('populated_identity');
  await sql.begin(async tx=>{
   await tx.unsafe("set local lock_timeout='1s'");
   await tx.unsafe("set local statement_timeout='5s'");
   const [guard]=await tx`select count(*)=2 and
     not exists(select from billing_candidate.customer_sandbox_window)
     and billing_candidate.release_enabled() is false
     and billing_candidate.check_active_session(${a.id},${first})
     and billing_candidate.check_active_session(${a.id},${other})
     and billing_candidate.check_active_session(${b.id},${peer})
     and not exists(select from pg_trigger where not tgisinternal and tgrelid in
      ('public.ask_conversations'::regclass,'public.ask_messages'::regclass,'public.memories'::regclass))
     and (select count(*) from pg_constraint where conrelid in ('public.ask_conversations'::regclass,
      'public.ask_messages'::regclass,'public.memories'::regclass) and convalidated and
      pg_get_constraintdef(oid)='FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE')=3 as ok
     from auth.users u join public.family_account_memberships m on m.profile_id=u.id
     where u.raw_app_meta_data->>'solapath_fixture'='continuity-v1' and
       u.raw_app_meta_data->>'solapath_run'=${marker} and u.created_at>now()-interval '5 minutes'
       and m.family_profile_id=${familyId} and
       ((u.id=${a.id} and m.id=${ownerId} and m.role='OWNER' and u.email=${'probe-continuity-en-'+marker+'@example.invalid'})
        or (u.id=${b.id} and m.id=${adultId} and m.role='ADULT' and u.email=${'probe-continuity-es-'+marker+'@example.invalid'}))`;
   expect(guard?.ok===true);
   progress('populated_fixtures');
   for(const [person,id,lang] of ([[a,chat,'en'],[b,otherChat,'es']] as const)){
    await tx`insert into public.ask_conversations(id,user_id,title,intent,language)
       values(${id},${person.id},${'Patience Paciencia '+person.name},'life',${lang})`;
    await tx`insert into public.ask_messages(user_id,conversation_id,role,body)
       values(${person.id},${id},'user',${'history-'+person.name})`;
    await tx`insert into public.memories(user_id,category,content,active)
       values(${person.id},'life',${'memory-'+person.name},true)`;
   }
  });
  progress('populated_retrieval');
  await change(true);
  await checkMemory(a.c,a.id,true,'Patience',{expected:chat});
  await checkMemory(second,a.id,true,'Paciencia',{expected:chat});
  await checkMemory(second,a.id,true,'Patience',{current:chat});
  await checkMemory(b.c,b.id,false,'Paciencia');
  checks.push('only_own_prior_title_in_two_languages');
  progress('withdraw_in_flight');
  await checkMemory(second,a.id,true,'Patience',{withdraw:()=>change(false)});
  await checkMemory(a.c,a.id,false,'Patience');
  checks.push('second_device_withdrawal_before_response_discards_recall');
  progress('populated_archive');
  const touched=await sql`update public.ask_conversations set archived_at=now()
    where id=${chat} and user_id=${a.id} and archived_at is null returning id`;
  expect(touched.length===1);
  await change(true);
  await checkMemory(second,a.id,true,'Paciencia');
  await change(false);
  checks.push('archived_chat_no_longer_recalled');
  progress('populated_downloads');
  for(const [person,otherPerson,id,archived] of ([[a,b,chat,true],[b,a,otherChat,false]] as const)){
   const v=await read(person.c,person.id);
   expect(v.ask_messages.length===1&&v.ask_conversations.length===1&&v.memories.length===1);
   expect(v.ask_messages[0].body==='history-'+person.name&&v.memories[0].content==='memory-'+person.name&&
     v.ask_conversations[0].id===id&&Boolean(v.ask_conversations[0].archived_at)===archived&&
     !JSON.stringify(v).includes(otherPerson.name));
  }
  checks.push('private_chat_and_memory_exports_while_joined');
  await paidSnapshot(sql,{a,b,first,other,peer,ownerId,adultId,familyId,progress,checks,second,change});
 }finally{await sql.end({timeout:2}).catch(()=>{})}
}

// The release flag, model purchase, simulated eligibility and reservations
// can be seen only inside this transaction. There is no commit success path.
async function paidSnapshot(sql:ReturnType<typeof postgres>,{a,b,first,other,peer,ownerId,adultId,familyId,progress,checks,second,change}:PaidArgs){
 const discard=new Error('discard test values');
 const ref=String(BigInt('0x'+crypto.randomUUID().replaceAll('-','').slice(0,16))+10n**19n);
 const plus=(BigInt(ref)+1n).toString();
 progress('private_ledger_scope');
 try{
  await sql.begin(async(tx:postgres.TransactionSql)=>{
   await tx.unsafe("set local lock_timeout='500ms'");
   await tx.unsafe("set local statement_timeout='4s'");
   const [pre]=await tx`select pg_try_advisory_xact_lock(724363,12018)
    and not exists(select from billing_candidate.customer_sandbox_window)
    and billing_candidate.release_enabled() is false
    and not exists(select from billing_candidate.daily_usage where account_id in (${a.id},${b.id}))
    and not exists(select from billing_candidate.lineages where account_id in (${a.id},${b.id}) or original_transaction_id in (${ref},${plus}))
    and not exists(select from billing_candidate.transaction_owners where transaction_id in (${ref},${plus}))
    and not exists(select from pg_trigger where not tgisinternal and tgrelid='billing_candidate.purchase_binding_config'::regclass)
    and (select count(*) from billing_candidate.usage_limits where (plan='free' and daily_ask=5) or (plan in ('family','personal_plus') and daily_ask=50))=3 as ok`;
   expect(pre.ok===true);
   const rows=await tx`update billing_candidate.purchase_binding_config set enabled=true where singleton and not enabled returning singleton`;
   expect(rows.length===1);
   const balance=async(id:string,sid:string)=>(await tx`select public.billing_session_ask_allowance(${id},${sid},false) as result`)[0].result;
   const spend=async(id:string,sid:string)=>(await tx`select public.billing_reserve_session_ask(${id},${sid},false,true) as result`)[0].result;
   progress('session_limits');
   expect(await spend(a.id,peer)==='unavailable'&&await spend(b.id,peer)==='upgrade_required');
   expect((await balance(a.id,first)).remaining===5);
   const [bound]=await tx`select public.billing_bind_purchase(${ref},${a.id},${ref},now()-interval '5 seconds',now()-interval '5 seconds',
     'com.rfgforge.solapath.family.monthly',now()+interval '1 day') as result`;
   expect(bound.result==='stored');
   expect(await spend(a.id,first)==='allowed'&&(await balance(a.id,other)).remaining===49);
   progress('ask_prepare');
   await change(true);
   await tx.unsafe('savepoint before_answers');
   await exerciseAsk({tx,a,b,first,other,second,change,balance,progress,checks});
   await tx.unsafe('rollback to savepoint before_answers');
   expect((await balance(a.id,other)).remaining===49);
   const invite=async()=>(await tx`select billing_candidate.invite_family_seat(${a.id},${familyId},${b.id}) as seat`)[0].seat;
   expect(await invite()===null);
   progress('separate_invitation');
   await tx`insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at) values
    (${ownerId},${a.id},now()-interval '1 day',now()+interval '1 day'),(${adultId},${b.id},now()-interval '1 day',now()+interval '1 day')`;
   const seat=await invite();
   expect(typeof seat==='string'&&uuid.test(seat)&&await spend(b.id,peer)==='upgrade_required');
   const accept=async(id:string)=>(await tx`select billing_candidate.accept_family_seat(${id},${seat}) as ok`)[0].ok;
   expect(await accept(a.id)===false&&await accept(b.id)===true);
   progress('shared_allowance');
   expect(await spend(b.id,peer)==='allowed'&&(await balance(b.id,peer)).remaining===49);
   expect((await balance(a.id,other)).remaining===49);
   await tx.unsafe('savepoint before_removal');
   const [revoked]=await tx`select billing_candidate.revoke_family_seat(${a.id},${seat}) as ok`;
   expect(revoked.ok===true&&(await balance(b.id,peer)).remaining===4&&await spend(b.id,peer)==='upgrade_required');
   expect((await balance(a.id,first)).remaining===49);
   await tx.unsafe('rollback to savepoint before_removal');
   expect((await balance(b.id,peer)).remaining===49);
   progress('independent_plus');
   const [personal]=await tx`select public.billing_bind_purchase(${plus},${b.id},${plus},now()-interval '3 seconds',
    now()-interval '3 seconds','com.rfgforge.solapath.plus.annual',now()+interval '1 year') as result`;
   expect(personal.result==='stored');
   const [removed]=await tx`select billing_candidate.revoke_family_seat(${a.id},${seat}) as ok`;
   const personalBalance=await balance(b.id,peer);
   expect(removed.ok===true&&personalBalance.plan==='personal_plus'&&personalBalance.remaining===49);
   expect(await spend(b.id,peer)==='allowed'&&(await balance(b.id,peer)).remaining===48);
   checks.push('own_plus_survives_family_removal_without_counter_reset');
   progress('last_use');
   // Simulate the preceding uses. Exercise the actual reservation for the
   // last one, then the second login. This is a serial, not a race, test.
   const last=await tx`update billing_candidate.daily_usage set used=49
    where account_id=${a.id} and used=1 and feature='ask'
    and day_utc=(clock_timestamp() at time zone 'UTC')::date returning used`;
   expect(last.length===1&&(await balance(a.id,other)).remaining===1);
   expect(await spend(a.id,other)==='allowed'&&await spend(a.id,first)==='limit_reached');
   expect((await balance(a.id,other)).remaining===0&&(await balance(a.id,first)).remaining===0);
   expect((await balance(b.id,peer)).remaining===48);
   checks.push('last_paid_use_shared_between_two_live_sessions_only');
   progress('paid_expiry');
   const [expired]=await tx`select billing_candidate.record_observation(${ref},${a.id},${ref},now(),now(),
     'com.rfgforge.solapath.family.monthly',2,now(),false,'Production') as result`;
   expect(expired.result==='stored');
   const after=await balance(a.id,first);
   expect(after.plan==='free'&&after.remaining===0&&await spend(a.id,other)==='upgrade_required');
   const [usage]=await tx`select used from billing_candidate.daily_usage where account_id=${a.id} and feature='ask'`;
   expect(usage.used===50&&(await balance(b.id,peer)).remaining===48);
   const [saved]=await tx`select (select count(*) from public.ask_messages where user_id in (${a.id},${b.id}))=2
    and (select count(*) from public.memories where user_id in (${a.id},${b.id}))=2 as ok`;
   expect(saved.ok===true);
   checks.push('family_expiry_preserves_history_and_other_adult_balance');
   throw discard;
  });
  throw Error('unexpected commit');
 }catch(e){if(e!==discard)throw e}
 progress('private_ledger_rollback');
 const [clean]=await sql`select billing_candidate.release_enabled() is false
   and not exists(select from billing_candidate.daily_usage where account_id in (${a.id},${b.id}))
   and not exists(select from billing_candidate.lineages where original_transaction_id in (${ref},${plus}))
   and not exists(select from billing_candidate.transaction_owners where transaction_id in (${ref},${plus}))
   and not exists(select from billing_candidate.family_adult_eligibility where membership_id in (${ownerId},${adultId}))
   and not exists(select from billing_candidate.family_seats where purchaser_id=${a.id} or recipient_id=${b.id}) as ok`;
 expect(clean.ok===true);
 checks.push('live_logins_synthetic_seat_consent_and_separate_limits','revocation_preserves_count_then_ledger_rolled_back');
}
