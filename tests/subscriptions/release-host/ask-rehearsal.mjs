// Build a temporary, project-bound test. No deployment or invocation here.
// Only the outer adapter can read deployment settings or use real HTTP.
import {build} from 'esbuild';
import {bundleHandler} from './ask-session-checks.mjs';

const staging='https://axlfbhiedcrefyffmfvs.supabase.co';

async function exercise(probe) {
 const checks=[];
 function check(name,value){
  if(!value)throw Error(name);
  checks.push(name);
 }
 const account=crypto.randomUUID(),session=crypto.randomUUID();
 const token='fixture.'+btoa(JSON.stringify({sub:account,session_id:session,aal:'aal1'})).replaceAll('=','').replaceAll('+','-').replaceAll('/','_')+'.fixture';
 const env={SUPABASE_URL:'https://offline.invalid',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  SOLAPATH_PREMIUM_ENFORCEMENT_ENABLED:'true',SOLAPATH_COMMERCIAL_CONTENT_ENFORCEMENT_ENABLED:'true',
  AI_PROVIDER:'openai',OPENAI_API_KEY:'fixture',AI_RETRY_COUNT:'0'};
 let handler,lastStatus,mode='disabled',requests=0,generated=0,reserves=0,records=0,rateWrites=0,unexpected=0;
 const runtime={serve:fn=>{handler=fn},env:{get:key=>env[key]}};
 const localConsole={error(){},warn(){},log(){}};
 const localSession={auth:{getSession:async()=>({data:{session:{access_token:token,user:{id:account}}}})}};
 const reject=()=>{unexpected++;throw Error('unexpected fixture request')};
 async function transport(target,opts={}){
  const url=new URL(target),path=url.pathname;
  if(target==='https://api.openai.com/v1/chat/completions'){
   generated++;
   if(mode==='fallback')return new Response(null,{status:429});
   const answer_summary=mode==='wrong_passage'?'Read Romans 8:28.':'John 1:5 speaks about light.';
   return Response.json({choices:[{message:{content:JSON.stringify({answer_summary})}}]});
  }
  if(url.origin!==env.SUPABASE_URL)return reject();
  if(path==='/functions/v1/the-way-intelligence'){
   requests++;
   const result=await handler(new Request(target,opts));
   lastStatus=result.status;
   return result;
  }
  if(path==='/auth/v1/user')return mode==='signed_out'?new Response(null,{status:401}):Response.json({id:account});
  if(path==='/rest/v1/profiles'){
   if(mode==='no_profile'){
    const rows=await probe('profile',account,session);
    check('empty_profile',Array.isArray(rows)&&rows.length===0);
    return Response.json(rows);
   }
   return Response.json([{ai_processing_consent:mode!=='no_consent',ai_processing_consent_version:'2026-11-05-v1'}]);
  }
  if(path==='/rest/v1/rate_limit_buckets'){
   if(!opts.method){
    if(mode==='disabled'){
     const rows=await probe('bucket',account,session);
     check('empty_bucket',Array.isArray(rows)&&rows.length===0);
     return Response.json(rows);
    }
    return Response.json(mode==='throttle'?[{tokens:0,last_refill_at:new Date(Date.now()).toISOString()}]:[]);
   }
   const body=JSON.parse(opts.body);
   if(opts.method!=='POST'||body.identifier!==account||body.tokens!==19)return reject();
   rateWrites++;
   return Response.json([{tokens:body.tokens}]);
  }
  if(path==='/rest/v1/rpc/billing_check_active_session'){
   const args=JSON.parse(opts.body);
   if(args.p_account!==account||args.p_session!==session)return reject();
   return Response.json(true);
  }
  if(path==='/rest/v1/rpc/billing_reserve_session_ask'){
   const args=JSON.parse(opts.body);
   if(args.p_account!==account||args.p_session!==session||args.p_aal2!==false||args.p_advanced!==(mode==='upgrade_required'))return reject();
   reserves++;
   if(mode==='disabled'){
    const result=await probe('reserve',account,session);
    check('disabled_reservation',result==='disabled');
    return Response.json(result);
   }
   if(mode==='lost_reply')throw Error('synthetic lost reply');
   return Response.json(['upgrade_required','limit_reached','unavailable'].includes(mode)?mode:'allowed');
  }
  if(path==='/rest/v1/ai_usage_log'||path==='/rest/v1/audit_trail'){
   if(opts.method!=='POST'||opts.body.includes(token)||opts.body.includes('fixture question'))return reject();
   records++;
   return new Response(null,{status:503});
  }
  return reject();
 }
 const app=loadCandidate();
 check('release_closed',await probe('enabled',account,session)===false);
 check('no_session',await probe('session',account,session)===false);
 check('no_checkout_limits',await probe('limits',account,session)===null);
 const health=await handler(new Request(env.SUPABASE_URL+'/health'));
 check('passive_health',health.status===200&&(await health.json()).provider_check==='not_run'&&generated===0);
 const ask=lang=>app.fetchIntelligenceResponse('fixture question',null,mode==='upgrade_required'?'deep_study':'simple',[],undefined,lang);
 for(const [state,en,es] of [
  ['no_profile','permission',null],['disabled','verify your access',null],
  ['signed_out','sign in','Inicia sesión'],['no_consent','permission','permiso'],
  ['throttle','a moment','un momento'],['limit_reached','daily limit','límite diario'],
  ['upgrade_required','Deep study','estudio profundo'],['unavailable','verify your access','verificar tu acceso'],
  ['lost_reply','verify your access','verificar tu acceso']
 ]){
  mode=state;
  const status={no_profile:403,disabled:503,signed_out:401,no_consent:403,throttle:429,
   limit_reached:429,upgrade_required:403,unavailable:503,lost_reply:503}[state];
  for(const [lang,message] of [['English',en],['Spanish',es]]){
   if(!message)continue;
   let error;
   const count=requests;
   try{await ask(lang)}catch(e){error=e.message}
   check(state+'_'+lang,lastStatus===status&&error?.includes(message)&&requests===count+1&&generated===0&&records===0);
  }
 }
 check('denial_counts',reserves===9&&rateWrites===9);
 mode='success';
 const answer=await ask('English');
 check('accepted_despite_log_failure',answer.answer_summary==='John 1:5 speaks about light.'&&answer.validation_passed===true&&
  answer.automatic_reflection_retry_allowed===false&&generated===1&&records===2);
 mode='fallback';
 const fallback=await ask('Spanish');
 check('spanish_local_fallback',fallback.provider==='development-fallback'&&fallback.answer_summary.includes('La Escritura')&&generated===2);
 mode='wrong_passage';
 const before=requests;
 let error;
 try{
  await app.generateReflectionResponse({profile:null,reflection:'fixture question',responseLanguage:'en',
   theologicalDepth:'simple',context:{passageReference:'John 1:5'}});
 }catch(e){error=e.message}
 check('no_second_reflection',error?.includes('still saved')&&requests===before+1&&generated===3);
 check('closed_transport',unexpected===0&&requests===19&&reserves===12&&rateWrites===12);
 return {test_only:true,checks,requests,simulated_generations:generated,simulated_reservations:reserves};
}

// The URL, projection, method, and arguments are fixed here. No original
// request fields reach the adapter. The reservation can only receive a fresh
// nonexistent account and session. A live release fails the first check.
async function runProbe(origin,op,account,session){
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!key)throw Error('configuration');
 const rpc='/rest/v1/rpc/';
 const ids={p_account:account,p_session:session};
 const routes={
  enabled:[rpc+'billing_release_enabled',{}],
  session:[rpc+'billing_check_active_session',ids],
  limits:[rpc+'billing_checkout_ask_limits',{}],
  profile:['/rest/v1/profiles?id=eq.'+account+'&select=ai_processing_consent,ai_processing_consent_version,memory_enabled&limit=1'],
  bucket:['/rest/v1/rate_limit_buckets?identifier=eq.'+account+'&endpoint=eq.intelligence&select=tokens,last_refill_at'],
  reserve:[rpc+'billing_reserve_session_ask',{...ids,p_aal2:false,p_advanced:false}]
 };
 const [path,body]=routes[op];
 const response=await fetch(origin+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(4500),
  headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 if(!response.ok)throw Error('service');
 const value=await response.json();
 if(!body&&(!Array.isArray(value)||value.length!==0))throw Error('unexpected record');
 return value;
}

export async function assembleAskRehearsal({challengeHash,expires}){
 if(!/^[a-f0-9]{64}$/.test(challengeHash)||!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+900000)
  throw Error('invalid rehearsal scope');
 const server=(await bundleHandler(false,[{name:'isolate',setup(ctx){
  ctx.initialOptions.define={Deno:'runtime',fetch:'transport',console:'localConsole'};
  ctx.initialOptions.minify=true;
 }}])).outputFiles[0].text;
 const client=(await build({stdin:{resolveDir:process.cwd(),contents:`
  export {fetchIntelligenceResponse} from './src/lib/intelligenceService.ts';
  export {generateReflectionResponse} from './src/lib/reflectionEngine.ts';`},
  write:false,bundle:true,platform:'neutral',format:'iife',globalName:'client',minify:true,
  define:{fetch:'transport','import.meta.env.VITE_SUPABASE_URL':'env.SUPABASE_URL','import.meta.env.VITE_SUPABASE_ANON_KEY':'env.SUPABASE_ANON_KEY'},
  plugins:[{name:'fake-session',setup(ctx){
   ctx.onResolve({filter:/^\.\/supabase$/},()=>({path:'session',namespace:'mock'}));
   ctx.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const supabase=localSession'}));
  }}]})).outputFiles[0].text;
 const load='(()=>{'+server+'\n'+client+'\nreturn client})()';
 if(/\b(fetch|Deno|globalThis|XMLHttpRequest|WebSocket|require|import|eval|Function)\b/.test(load.replace("Highly sensitive memories require explicit opt-in","")))throw Error('unexpected runtime reference');
 const candidate=exercise.toString().replace('loadCandidate()',()=>load);
 if(candidate.includes('loadCandidate('))throw Error('unassembled candidate');
 return `const staging='${staging}';
${runProbe.toString()}
${candidate}
Deno.serve(async req=>{
 if(Deno.env.get('SUPABASE_URL')!==staging||Date.now()>=${expires})return new Response(null,{status:410});
 if(req.method!=='POST')return new Response(null,{status:405});
 const code=req.headers.get('x-rehearsal')||'';
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code))),x=>x.toString(16).padStart(2,'0')).join('');
 if(!code||digest!=='${challengeHash}')return new Response(null,{status:403});
 try{return Response.json(await exercise((...args)=>runProbe(staging,...args)),{headers:{'Cache-Control':'no-store'}})}
 catch{return Response.json({test_only:true,failed:true},{status:500})}
});\n`;
}
