// Exercise the actual Ask handler. For the short-term tests, Auth, daily reservation and
// generation are local fakes. Each bucket operation runs real PostgreSQL SQL.
import {readFileSync} from 'node:fs';
import {test,after} from 'node:test';
import {runInNewContext} from 'node:vm';
import {promisify} from 'node:util';
import {execFile} from 'node:child_process';
import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {rateDDL} from './staging-ask-rate.mjs';
import {installReleaseFixture} from './release-fixture.mjs';
import {checkDailyAllowance} from './ask-daily-concurrency.mjs';
import {bundleHandler,installAskFixture} from './ask-session-checks.mjs';

const socket=process.env.SOLAPATH_DISPOSABLE_SOCKET;
const db=socket?null:new PGlite();
after(async()=>{await db?.close()});
const psql=['-X','-qAt','-h',socket,'-p','5432','-d','ask_fixture','-v','ON_ERROR_STOP=1'];
const options={env:{PATH:process.env.PATH,LC_ALL:'C'},timeout:12000};
const query=async sql=>{
 if(db)return (await db.exec(sql)).at(-1).rows.map(r=>r.item);
 // Only the socket of the disposable cluster created by ask-rate-postgres.sh.
 assert.match(socket,/^\/tmp\/solapath-ask-[A-Za-z0-9]+$/);
 const result=await promisify(execFile)('psql',[...psql,'-c',sql],options);
 return result.stdout.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
};
const user='20ad2247-41fa-43a5-a8a8-96d6baf791cc',session=crypto.randomUUID();
const bearer='mock.'+Buffer.from(JSON.stringify({sub:user,session_id:session,aal:'aal1'})).toString('base64url')+'.fixture';
const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'local-only',
 SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
const source=(await bundleHandler()).outputFiles[0].text;
await installReleaseFixture(query);
await installAskFixture(query);
await query(readFileSync(new URL('./ask-allowance.sql',import.meta.url),'utf8'));
await query(`alter role service_role bypassrls;
 insert into auth.users(id) values('${user}');
 insert into public.profiles values('${user}');
 ${rateDDL}`);
const table='public.rate_limit_buckets';
const where=`identifier='${user}' and endpoint='intelligence'`;
const balance=async()=>query(`select to_jsonb(tokens) item from ${table} where ${where}`);
const prior='2026-12-18T10:00:00.000Z';
async function round({initial,count,drop=false,elapsed=0}){
 await query('reset role;truncate '+table);
 if(initial!==null)await query(`insert into ${table}(identifier,endpoint,tokens,last_refill_at)
   values('${user}','intelligence',${initial},'${prior}')`);
 let reads=0,writes=0,allowed=0,generated=0,handler;
 const unexpected=[];
 // Force every contender to see the same committed snapshot before any write.
 const gate=Promise.withResolvers();
 const timer=setTimeout(()=>gate.reject(Error('read barrier timed out')),10000);
 const time=Date.parse(prior)+elapsed;
 class Clock extends Date{static now(){return time}}
 const bucket=async(url,options)=>{
  const args=url.searchParams;
  assert.equal(options.headers.Authorization,'Bearer local-only');
  if(options.method!=='POST'){
   assert.equal(args.get('identifier'),'eq.'+user);
   assert.equal(args.get('endpoint'),'eq.intelligence');
  }
  const role='set role service_role;';
  const run=async statement=>query(role+statement);
  if(!options.method){
   assert.equal(args.get('select'),'tokens,last_refill_at');
   const rows=await run(`select json_build_object('tokens',tokens,'last_refill_at',last_refill_at) item from ${table} where ${where}`);
   if(++reads===count)gate.resolve();
   await gate.promise;
   return Response.json(rows);
  }
  assert.equal(options.headers.Prefer,'return=representation');
  assert.equal(args.get('select'),'tokens');
  const {tokens,last_refill_at:stamp,identifier,endpoint}=JSON.parse(options.body);
  assert.equal(stamp,new Date(time).toISOString());
  assert.equal(typeof tokens,'number');
  let sql;
  if(options.method==='POST'){
   assert.equal(identifier,user);assert.equal(endpoint,'intelligence');
   sql=`insert into ${table}(identifier,endpoint,tokens,last_refill_at) values('${user}','intelligence',${tokens},'${stamp}')`;
  }else{
   assert.equal(options.method,'PATCH');
   assert.equal(args.get('tokens'),'eq.'+initial);
   assert.equal(new Date(args.get('last_refill_at').slice(3)).toISOString(),prior);
   sql=`update ${table} set tokens=${tokens},last_refill_at='${stamp}' where ${where} and tokens=${initial} and last_refill_at='${prior}'`;
  }
  try{
   const rows=await run(sql+" returning json_build_object('tokens',tokens) item");
   writes+=rows.length;
   if(drop)throw Error('lost_reply');
   return Response.json(rows);
  }catch(error){
   if(error.code==='23505'||error.stderr?.includes('duplicate key value violates unique constraint'))return new Response(null,{status:409});
   throw error;
  }
 };
 const transport=async(target,options={})=>{
  const url=new URL(target),p=url.pathname;
  if(target==='https://api.openai.com/v1/chat/completions'){
   generated++;return Response.json({choices:[{message:{content:'{"answer_summary":"Fixture answer."}'}}]});
  }
  if(url.origin===env.SUPABASE_URL){
   if(p==='/auth/v1/user')return Response.json({id:user});
   if(p==='/rest/v1/profiles')return Response.json([{ai_processing_consent:true,ai_processing_consent_version:'2026-11-05-v1'}]);
   if(p==='/rest/v1/rate_limit_buckets'){
    try{return await bucket(url,options)}catch(error){if(error.message!=='lost_reply')unexpected.push(error.message);throw error}
   }
   if(p==='/rest/v1/rpc/billing_check_active_session')return Response.json(true);
   if(p==='/rest/v1/rpc/billing_reserve_session_ask'){allowed++;return Response.json('allowed')}
   if(/^\/rest\/v1\/(retrieval_cache|library_sources|source_chunks|ai_usage_log|audit_trail)$/.test(p))return Response.json([]);
  }
  unexpected.push(p);throw Error('unexpected transport');
 };
 runInNewContext(source,{Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},fetch:transport,
  Response,Request,URL,Date:Clock,TextEncoder,TextDecoder,crypto,atob,btoa,AbortController,setTimeout,clearTimeout});
 const send=()=>handler(new Request(env.SUPABASE_URL,{method:'POST',headers:{authorization:'Bearer '+bearer},
  body:JSON.stringify({question:'What is hope?',conversation_history:[]})}));
 try{
  const responses=await Promise.all(Array.from({length:count},send));
  assert.deepEqual(unexpected,[]);assert.equal(reads,count);
  return {codes:responses.map(r=>r.status).sort(),writes,allowed,generated,balance:await balance()};
 }finally{clearTimeout(timer)}
}
test('Ask concurrent first requests create one counter and allow one generation',async()=>{
 assert.deepEqual(await round({initial:null,count:4}),{codes:[200,503,503,503],writes:1,allowed:1,generated:1,balance:[19]});
});
test('Ask concurrent updates spend the last token exactly once',async()=>{
 assert.deepEqual(await round({initial:1,count:4}),{codes:[200,503,503,503],writes:1,allowed:1,generated:1,balance:[0]});
});
test('Ask lost write acknowledgement never starts a daily reservation or a provider request',async()=>{
 for(const initial of [null,1])assert.deepEqual(await round({initial,count:1,drop:true}),
  {codes:[503],writes:1,allowed:0,generated:0,balance:[initial===null?19:0]});
});
test('Ask refill handles fractional balances without crossing the threshold early',async()=>{
 for(const [elapsed,status,left] of [[5999,429,0],[6000,200,0],[6001,200,0.000166],[600000,200,19]]){
  const n=Number(status===200);
  assert.deepEqual(await round({initial:0,count:1,elapsed}),{codes:[status],writes:n,allowed:n,generated:n,balance:[left]});
 }
});

// Exercise the daily RPC separately so that the short-term guard cannot mask a double spend.
checkDailyAllowance({query,source,env,user,session,psql:socket?psql:null,options});

// These tests require distinct backend processes, unavailable in the in-memory fixture.
if(socket){
 const {checkFamilyConcurrency}=await import('./family-concurrency.mjs');
 checkFamilyConcurrency({query,psql,options});
}
