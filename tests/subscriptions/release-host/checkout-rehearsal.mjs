// Build a closed test fixture. No deployment, secret handling or invocation here.
// Bundle the same assembled Edge handler and client together. External adapters
// are replaced at build time. Every request gets a new module graph and state.
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

async function exercise(plans,Buffer){
  const checks=[];
  function check(name,ok){
    if(!ok)throw Error(name);
    checks.push(name);
  }
  const id=n=>'71000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const owner=id(1),recipient=id(2),other=id(3);
  const people=[owner,recipient,other];
  const token=account=>'fixture.'+Buffer.from(JSON.stringify({session_id:id(10+people.indexOf(account))})).toString('base64url')+'.'+people.indexOf(account);
  const project='https://abcdefghijklmnopqrst.supabase.co';
  const dailyAsk={free:3,personal_plus:17,family:29};
  const env={SOLAPATH_APPROVED_ASK_LIMITS:'v1:3:17:29',SUPABASE_URL:project,SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
    SOLAPATH_PRODUCTION_BILLING_ENABLED:'true',SOLAPATH_BILLING_RELEASE_APPROVED:'true',
    SOLAPATH_BILLING_EXPECTED_PROJECT_URL:project};
  let account=owner,plan=plans.renewed,gate=true,handler,stale=false,storage='already_stored';
  const runtime={env:{get:k=>env[k]},serve:fn=>{handler=fn}};
  const bundle='com.rfgforge.solapath',productId=bundle+'.family.monthly';
  const seat={invitation_id:id(4),family_id:id(5),purchaser_id:owner,recipient_id:recipient,
    state:'accepted',expires_at:new Date(Date.now()+86400000).toISOString()};
  const proof={transactionId:'8001',signedTransaction:'fixture.tx.signature'};
  const now=Date.now();
  const tx={environment:'Production',bundleId:bundle,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',
    originalTransactionId:'7001',transactionId:proof.transactionId,appAccountToken:owner,productId,
    purchaseDate:now-86400000,expiresDate:now+86400000,signedDate:now-1000};
  const apple={environment:'Production',appAppleId:6803636196,
    verifyAndDecodeTransaction:async value=>{
      if(value!==proof.signedTransaction)throw Error('unexpected proof');
      return tx;
    },
    getAllSubscriptionStatuses:async()=>({environment:'Production',appAppleId:6803636196,bundleId:bundle,
      data:[{lastTransactions:[{originalTransactionId:'7001',status:1,signedTransactionInfo:proof.signedTransaction}]}]})};
  let purchases=0,finishes=0,writes=0,restore=0,recovery=0,acks=0;
  const db={auth:{getUser:async value=>{
    const user=people.find(p=>token(p)===value);
    return {data:{user:user?{id:user}:null}};
  }},rpc:async(name,args)=>{
    const who=args.p_account;
    if(name==='billing_check_active_session')return {data:!stale&&people.includes(who)&&args.p_session===id(10+people.indexOf(who))};
    if(name==='billing_checkout_ask_limits')return {data:dailyAsk};
    if(name==='billing_release_enabled')return {data:gate};
    if(name==='billing_resolve_purchaser')return {data:who===owner?plan:'free'};
    if(name==='billing_list_family_seats')return {data:[owner,recipient].includes(args.p_actor)&&plan==='family'?[seat]:[]};
    if(name==='billing_bind_purchase'&&who===owner&&args.p_transaction===proof.transactionId&&args.p_original===tx.originalTransactionId){
      writes++;
      return {data:storage};
    }
    throw Error('unexpected RPC');
  }};
  const api={auth:{getSession:async()=>({data:{session:account?{user:{id:account},access_token:token(account)}:null}})},
    functions:{invoke:async(name,{body,headers})=>{
      if(name!=='apple-subscription-production')throw Error('unexpected function');
      const r=await handler(new Request('https://fixture.invalid',{method:'POST',
        headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)}));
      const data=await r.json();
      if(r.ok&&['bound','already_bound'].includes(data.status)&&data.transactionId===proof.transactionId)acks++;
      return {data,error:!r.ok};
    }}};
  const native={
    productionCheckoutStatus:async()=>({enabled:true}),
    productionUnfinished:async ({accountToken})=>{
      if(accountToken!==account)throw Error('wrong account');
      return {transactions:[]};
    },
    productionPurchase:async()=>{purchases++;throw Error('unexpected sheet')},
    productionRestore:async()=>{restore++;return {transactions:[proof]}},
    productionTransactions:async()=>{recovery++;return {transactions:[proof]}},
    productionFinish:async row=>{
      if(row.accountToken!==owner||row.transactionId!==proof.transactionId||acks!==finishes+1)throw Error('bad finish');
      finishes++;
      return {status:'finished',transactionId:proof.transactionId};
    }};
  const app=makeModules();
  const status=async(p,on)=>{
    const s=await app.loadCustomerBillingStatus();
    return s.enabled===true&&s.plan===p&&s.checkoutEnabled===on&&!s.receiptCheck&&!s.reviewUnavailable;
  };
  const seats=async()=> (await app.listCustomerFamilySeats()).map(s=>s.recipient_id).join();
  const flag='SOLAPATH_NEW_PURCHASES_ENABLED';
  check('default_paused',await status('family',false));
  env[flag]='true';
  check('open_owner',await status('family',true)&&await seats()===recipient);
  account=other;
  check('open_free',await status('free',true)&&await seats()==='');
  account=recipient;
  check('open_recipient',await seats()===recipient);
  account=owner;
  check('cached_open',await status('family',true));
  env[flag]='false';
  for(const tier of ['plus','family'])for(const period of ['monthly','annual']){
    let reason;
    try{await app.purchaseCustomerMembership(bundle+'.'+tier+'.'+period,dailyAsk)}catch(e){reason=e.message}
    check(tier+'_'+period,reason==='checkout_paused'&&purchases===0);
  }
  check('paused_owner',await status('family',false)&&await seats()===recipient);
  account=recipient;
  check('paused_recipient',await seats()===recipient);
  account=other;
  check('paused_free',await status('free',false)&&await seats()==='');
  const rejected=await app.restoreCustomerMembership(true);
  check('other_rejected',rejected.unresolved===1&&writes===0&&finishes===0);
  account=null;
  check('signed_out',!(await app.loadCustomerBillingStatus()).enabled);
  account=owner;
  stale=true;
  check('inactive_session',!(await app.loadCustomerBillingStatus()).enabled);
  stale=false;
  const restored=await app.restoreCustomerMembership(true);
  check('restore',restored.verified===1&&restore===2&&finishes===1&&writes===1);
  storage='stale';
  const retry=await app.restoreCustomerMembership(false);
  check('unconfirmed_pending',retry.unresolved===1&&finishes===1&&writes===2);
  storage='stored';
  const recovered=await app.restoreCustomerMembership(false);
  check('retry_acknowledged',recovered.verified===1&&recovery===2&&finishes===2&&writes===3);
  for(const step of ['active','expired','before_refund','after_refund','repurchased','renewed']){
    plan=plans[step];
    const expected=['expired','after_refund'].includes(step)?'free':'family';
    check(step,await status(expected,false)&&await seats()===(expected==='family'?recipient:''));
  }
  gate=false;
  env[flag]='true';
  check('closed_gate',!(await app.loadCustomerBillingStatus()).enabled);
  gate=true;
  check('resume',await status('family',true)&&await seats()===recipient&&purchases===0&&acks===2&&finishes===2);
  return {test_only:true,checks,purchases,finishes,acks};
}

export async function assemble({plans,expires,challengeHash}){
  if(!/^[a-f0-9]{64}$/.test(challengeHash)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+1800000)
    throw Error('invalid rehearsal window');
  const history={};
  for(const key of ['active','expired','before_refund','after_refund','repurchased','renewed']){
    if(!['family','free'].includes(plans[key]))throw Error('missing decision');
    history[key]=plans[key];
  }
  const root=fileURLToPath(new URL('../../../',import.meta.url));
  const out=mkdtempSync(join(tmpdir(),'checkout-'));
  try{
    execFileSync(process.execPath,[join(root,'scripts/assemble-subscription-release-host.mjs'),out]);
    const mocks=new Map([
      ['npm:@supabase/supabase-js@2.57.4','export const createClient=()=>db'],
      ['./apple-server-adapter.ts','export const createAppleServerAdapter=()=>apple'],
      ['node:buffer','export {fixtureBuffer as Buffer}; const fixtureBuffer=Buffer;'],
      ['@capacitor/core',"export const Capacitor={getPlatform:()=>'ios'},registerPlugin=()=>native"],
      ['@/lib/secureStorage','export const checkoutStorage={read:async()=>null}'],
      ['@/lib/supabase','export const supabase=api']
    ]);
    const result=await build({stdin:{contents:'import "./index.ts";export * from '+JSON.stringify(join(root,'src/lib/customerAppleSubscriptions.ts')),
      resolveDir:out},write:false,bundle:true,platform:'neutral',format:'iife',globalName:'customer',target:'es2022',
      define:{Deno:'runtime'},legalComments:'none',minifyWhitespace:true,
      plugins:[{name:'fixtures',setup(b){
        b.onResolve({filter:/.*/},args=>mocks.has(args.path)?{namespace:'mock',path:args.path}:undefined);
        b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks.get(args.path)}));
      }}]});
    const source=result.outputFiles[0].text;
    if(/\b(?:fetch|Deno|globalThis|XMLHttpRequest|WebSocket|require|import)\b/.test(source))throw Error('fixture must be isolated');
    const run=exercise.toString().replace('const app=makeModules();',()=>source+'\nconst app=customer;');
    if(run.includes('makeModules('))throw Error('assembly failed');
    return `import {Buffer} from "node:buffer";
${run}
Deno.serve(async req=>{
 if(Deno.env.get('SUPABASE_URL')!=='https://axlfbhiedcrefyffmfvs.supabase.co'||Date.now()>=${expires})return new Response(null,{status:410});
 if(req.method!=='POST')return new Response(null,{status:405});
 const value=req.headers.get('x-rehearsal')||'';
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),x=>x.toString(16).padStart(2,'0')).join('');
 if(digest!=='${challengeHash}')return new Response(null,{status:403});
 try{return Response.json(await exercise(${JSON.stringify(history)},Buffer),{headers:{'Cache-Control':'no-store'}})}
 catch{return Response.json({test_only:true,failed:true},{status:500})}
});\n`;
  }finally{rmSync(out,{recursive:true,force:true})}
}
