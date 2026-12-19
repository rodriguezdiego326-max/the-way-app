// Only on the one-use local stack. Require PostgreSQL to confirm each wait.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID,randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {routines} from './circle-owner-local.mjs';
import {installAskFixture} from '../ask-session-checks.mjs';

const {GITHUB_RUN_ID}=process.env;
function connection(){
 const client=spawn('docker',['exec','-i','supabase_db_deletionlocal'+GITHUB_RUN_ID,
  'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
  {timeout:14000,stdio:['pipe','pipe','pipe']});
 let out='',err='';
 client.stdout.on('data',s=>out+=s);
 client.stderr.on('data',s=>err+=s);
 const done=once(client,'close');
 return {client,done,out:()=>out.trim(),err:()=>err.slice(0,300)};
}
async function overlap(sql,first,second,abort){
 const a=connection(),b=connection();
 const start="begin; set local statement_timeout='7s';set local idle_in_transaction_session_timeout='8s';";
 try{
  a.client.stdin.write(start+first+" reset role;select pg_backend_pid();\n");
  for(let i=0;i<100&&!a.out().includes('\n');i++)await delay(25);
  const [result,pid]=a.out().split('\n');
  assert.match(pid||'',/^\d+$/,a.err());
  b.client.stdin.end(start+second+' commit;\n');
  let blocked=false;
  for(let i=0;i<12&&!blocked;i++){
   await delay(35);
   blocked=sql(`select exists(select from pg_stat_activity where ${pid}=any(pg_blocking_pids(pid)))`)==='t';
  }
  assert.ok(blocked,'second connection never waited: '+b.err()+' '+b.out());
  a.client.stdin.end(abort?'rollback;\n':'commit;\n');
  assert.equal((await a.done)[0],0,a.err());
  assert.equal((await b.done)[0],0,b.err());
  return [result,b.out()];
 }finally{
  for(const {client} of [a,b])if(!client.stdin.writableEnded)client.stdin.end('rollback;\n');
  await Promise.all([a.done,b.done]);
 }
}
export async function concurrentAccess(sql){
 assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted');
 assert.equal(process.env.API_URL,'http://127.0.0.1:54321');
 assert.match(GITHUB_RUN_ID,/^\d+$/);
 const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
 const ask=[];
 await installAskFixture(s=>ask.push(s.replace(/^create table public\.church_profiles\(id uuid primary key\);/,'')));
 sql(['begin;',...ask,read('../ask-allowance.sql'),read('ask-profile.sql'),read('ordered-reservation.sql'),
   read('shared-links.sql'),routines,'update billing_candidate.purchase_binding_config set enabled=true;commit;'].join('\n'));
 try{
  for(const mode of ['buyer','adult','removal','circle','joining']){
   for(const order of ['close','action','abort']){
    const [a,b,c,sa,sb,sc,h,ma,mb,g]=Array.from({length:10},()=>randomUUID());
    const code=randomBytes(12).toString('hex'),tx='91'+String(Date.now())+String(Math.floor(Math.random()*1e4)).padStart(4,'0');
    const target=mode==='joining'?c:a,session=mode==='joining'?sc:sa;
    const remove=mode==='removal';
    const close=remove?`select billing_candidate.revoke_family_seat('${a}',(
      select invitation_id from billing_candidate.family_seats where family_id='${h}' and state='accepted'));`:`set local role service_role;select public.delete_account_for_session_v1('${target}','${session}','unknown',gen_random_uuid());`;
    const askFor=(u,s)=>`set local role service_role;select public.billing_reserve_session_ask('${u}','${s}',false,true);`;
    const join=`set local role authenticated;set local request.jwt.claim.sub='${c}';select public.accept_circle_invitation('${code}')->>'status';`;
    const circle=mode==='circle'||mode==='joining';
    const action=circle?join:mode==='buyer'?askFor(a,sa):askFor(b,sb);
    assert.equal(sql(`begin;
     insert into auth.users(id) values('${a}'),('${b}'),('${c}');
     insert into auth.sessions(id,user_id) values('${sa}','${a}'),('${sb}','${b}'),('${sc}','${c}');
     insert into public.profiles(id,display_name) values('${a}','Owner'),('${b}','Survivor'),('${c}','Joiner');
     insert into public.family_profiles(id,profile_id,family_name) values('${h}','${a}','Race');
     insert into public.family_account_memberships(id,family_profile_id,profile_id,role)
      values('${ma}','${h}','${a}','OWNER'),('${mb}','${h}','${b}','ADULT');
     insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at)
      values('${ma}','${a}',now()-interval '1 day',now()+interval '1 day'),('${mb}','${b}',now()-interval '1 day',now()+interval '1 day');
     select public.billing_bind_purchase('${tx}','${a}','${tx}',now()-interval '10 seconds',now()-interval '10 seconds',
      'com.rfgforge.solapath.family.monthly',now()+interval '1 day');
     select billing_candidate.accept_family_seat('${b}',billing_candidate.invite_family_seat('${a}','${h}','${b}'));
     insert into public.circles(id,name,owner_profile_id) values('${g}','Race','${a}');
     insert into public.circle_members(circle_id,profile_id,role) values('${g}','${a}','OWNER'),('${g}','${b}','MEMBER');
     insert into public.circle_invitations(circle_id,invited_by_profile_id,invite_code) values('${g}','${a}','${code}');
     insert into public.family_walks(family_profile_id,topic,passage_reference) values('${h}','Keep','John 1');
     commit;`),'stored\nt');
    const approved=circle?'joined':'allowed';
    const denied=circle?'invalid':mode==='buyer'?'unavailable':'upgrade_required';
    const first=order==='action';
    assert.deepEqual(await overlap(sql,first?action:close,first?close:action,order==='abort'),
      first?[approved,'t']:['t',order==='abort'?approved:denied],mode+' '+order);
    const gone=!remove&&order!=='abort',ownerGone=gone&&target===a,seatLost=ownerGone||(remove&&order!=='abort');
    assert.equal(sql(`select
     exists(select from public.profiles where id='${target}'),
     exists(select from account_closure.pending_auth where account_id='${target}'),
     exists(select from public.family_profiles where id='${h}' and profile_id='${ownerGone?b:a}'),
     exists(select from public.family_walks where family_profile_id='${h}' and topic='Keep'),
     exists(select from public.circle_members where circle_id='${g}' and profile_id='${b}' and role='MEMBER'),
     exists(select from public.circle_members where circle_id='${g}' and profile_id='${c}'),
     (select coalesce(sum(used),0) from billing_candidate.daily_usage where account_id='${b}'),
     (select coalesce(sum(used),0) from billing_candidate.daily_usage where account_id='${a}'),
     (select owner_profile_id is null from public.circles where id='${g}'),
     public.billing_session_ask_allowance('${b}','${sb}',false)->>'tier'`),
     [gone?'f':'t',gone?'t':'f','t','t','t',circle&&order!=='close'&&!(gone&&target===c)?'t':'f',
      (mode==='adult'||remove)&&order!=='close'?1:0,mode==='buyer'&&order!=='close'?1:0,ownerGone?'t':'f',seatLost?'free':'personal_plus'].join('|'),mode+' '+order);
    if(gone){
     assert.equal(sql(askFor(target,session)),'unavailable');
     // This isolated stack has synthetic, email-less Auth users only for
     // these races. The last charge stays private until login removal.
     assert.equal(sql(`delete from auth.users where id='${target}' and email is null
       and exists(select from account_closure.pending_auth where account_id='${target}') returning 1;
       select count(*) from billing_candidate.daily_usage where account_id='${target}';
       select count(*) from account_closure.pending_auth where account_id='${target}';
       select count(*) from auth.sessions where user_id='${target}';`),'1\n0\n0\n0');
    }
    console.log('PASS blocked overlap',mode,order);
   }
  }
 }finally{sql('update billing_candidate.purchase_binding_config set enabled=false;')}
 assert.equal(sql('select public.billing_release_enabled()'),'f');
}
