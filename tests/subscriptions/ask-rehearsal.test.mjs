import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {assembleAskRehearsal} from './release-host/ask-rehearsal.mjs';
const staging='https://axlfbhiedcrefyffmfvs.supabase.co';
const challengeHash=createHash('sha256').update('offline').digest('hex');
const expires=Date.now()+600000;
const source=await assembleAskRehearsal({challengeHash,expires});
function fixture({origin=staging,now=Date.now(),enabled=false,unexpectedRecord=false}={}){
 let handler;
 const calls=[],errors=[];
 class Clock extends Date{static now(){return now}}
 const external=async(target,opts)=>{
  const url=new URL(target),op=url.pathname.split('/').pop();
  const args=opts.body?JSON.parse(opts.body):{};
  calls.push({origin:url.origin,op,method:opts.method,redirect:opts.redirect,args,query:url.searchParams});
  const replies={billing_release_enabled:enabled,billing_checkout_ask_limits:null,billing_check_active_session:false,
   billing_reserve_session_ask:'disabled',profiles:unexpectedRecord?[{private:true}]:[],rate_limit_buckets:[]};
  return Response.json(replies[op]);
 };
 runInNewContext(source.replace('catch{return Response.json({test_only:true,failed:true}', 'catch(e){failure(e);return Response.json({test_only:true,failed:true}'),{
  Deno:{serve:fn=>{handler=fn},env:{get:key=>({SUPABASE_URL:origin,SUPABASE_SERVICE_ROLE_KEY:'local-only'})[key]}},
  failure:e=>errors.push(e.message),fetch:external,Request,Response,URL,Date:Clock,TextEncoder,TextDecoder,
  AbortController,AbortSignal,setTimeout,clearTimeout,crypto,atob,btoa});
 const invoke=(value='offline',method='POST')=>handler(new Request(staging,{method,headers:{'x-rehearsal':value},
  body:method==='POST'?'{"question":"untrusted","account":"override","url":"https://untrusted.invalid"}':undefined}));
 return {invoke,calls,errors};
}
test('Ask rehearsal runs both languages with a fixed Staging transport and no external generation',async()=>{
 const {invoke,calls,errors}=fixture();
 const result=await invoke();
 assert.deepEqual(errors,[]);
 assert.equal(result.status,200);
 assert.equal(result.headers.get('cache-control'),'no-store');
 const report=await result.json();
 assert.equal(report.requests,19);
 assert.equal(report.simulated_generations,3);
 assert.equal(report.simulated_reservations,12);
 assert.equal(new Set(report.checks).size,28);
 assert.doesNotMatch(JSON.stringify(report),/fixture question|local-only|untrusted|override|[a-f0-9]{8}-/);
 assert.deepEqual(calls.map(c=>c.op),['billing_release_enabled','billing_check_active_session','billing_checkout_ask_limits','profiles','rate_limit_buckets','billing_reserve_session_ask']);
 for(const c of calls){
  assert.equal(c.origin,staging);assert.equal(c.redirect,'error');
  assert.equal(c.method,c.op.startsWith('billing_')?'POST':'GET');
 }
 const ids=calls[1].args;
 assert.match(ids.p_account,/^[0-9a-f-]{36}$/);
 assert.match(ids.p_session,/^[0-9a-f-]{36}$/);
 assert.equal(calls[3].query.get('id'),'eq.'+ids.p_account);
 assert.equal(calls[4].query.get('identifier'),'eq.'+ids.p_account);
 assert.deepEqual(calls[5].args,{...ids,p_aal2:false,p_advanced:false});
 assert.deepEqual(await (await invoke()).json(),report);
 assert.notEqual(calls[7].args.p_account,ids.p_account);
});
test('Ask rehearsal rejects expired or wrong projects, methods and challenges before any reads',async()=>{
 for(const [config,code,method,status] of [[{origin:'https://other.invalid'},'offline','POST',410],[{now:expires},'offline','POST',410],
  [{},'offline','GET',405],[{},'wrong','POST',403],[{},'','POST',403]]){
  const {invoke,calls}=fixture(config);
  assert.equal((await invoke(code,method)).status,status);
  assert.equal(calls.length,0);
 }
 for(const settings of [{expires:0},{expires:Date.now()+1800000},{challengeHash:'none'}])
  await assert.rejects(assembleAskRehearsal({challengeHash,expires,...settings}),/invalid rehearsal scope/);
});
test('Ask rehearsal stops on enabled billing or unexpected records without returning data',async()=>{
 for(const config of [{enabled:true},{unexpectedRecord:true}]){
  const {invoke,calls}=fixture(config);
  const r=await invoke();
  assert.equal(r.status,500);
  assert.deepEqual(await r.json(),{test_only:true,failed:true});
  assert.equal(calls.length,config.enabled?1:4);
 }
});
