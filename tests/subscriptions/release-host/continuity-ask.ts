// Only called inside the disposable users' rollback-only billing transaction.
// Use the caller's real Auth session. No provider, AI credentials, commercial
// content, unscoped HTTP forwards, or persistent activity logs.
import {askFixture} from './ask-handler.ts';
import type { FixtureClient, FixturePair } from './continuity-exercise.ts';
import type postgres from 'npm:postgres@3.4.7';
type AskArgs=FixturePair&{
 tx:postgres.TransactionSql;
 first:string;
 other:string;
 change:(enabled:boolean)=>Promise<void>;
 balance:(account:string,session:string)=>Promise<{remaining:number}>;
};
type TransportOptions={headers?:Record<string,string>;body?:string;method?:string};
const expect=(ok:unknown)=>{if(!ok)throw Error('Ask continuity')};
export async function exerciseAsk({tx,a,b,first,other,second,change,balance,progress,checks}:AskArgs){
 const [guard]=await tx`select not exists(select from public.rate_limit_buckets where identifier=${a.id})
  and not exists(select from pg_trigger where not tgisinternal and tgrelid in
   ('public.rate_limit_buckets'::regclass,'public.ai_usage_log'::regclass,'public.audit_trail'::regclass)) as ok`;
 expect(guard.ok===true);
 let generated=0,reserved=0,usage=0,audited=0,invalid=false,checked=0;
 const invoke=async(client:FixtureClient,sid:string,spanish:boolean,withdraw:boolean)=>{
  const phase=(step:string)=>{if(!invalid)progress((spanish?'es_':'en_')+step)};
  phase('session');
  const token=(await client.auth.getSession()).data.session.access_token;
  const question=spanish?'¿Qué es la fe?':'What is faith?';
  const reply=spanish?'Respuesta de prueba.':'A local fixture response.';
  const transport=async(url:string,options:TransportOptions={})=>{
   const u=new URL(url),path=u.pathname;
   phase('route');
   if(url==='https://api.openai.com/v1/chat/completions'){
    phase('response_fixture');
    // This branch returns synthetic JSON locally, without calling fetch.
    expect(!withdraw&&options.headers!.Authorization==='Bearer local-test-only');
    expect(![a.id,b.id,token,first,other].some(x=>options.body!.includes(x)));
    generated++;
    return Response.json({choices:[{message:{content:JSON.stringify({answer_summary:reply})}}]});
   }
   expect(u.origin==='https://fixture.invalid');
   if(path==='/auth/v1/user'){
    phase('auth');
    expect(options.headers!.Authorization==='Bearer '+token);
    const {data,error}=await client.auth.getUser(token);
    expect(!error&&data?.user?.id===a.id);
    return Response.json({id:a.id});
   }
   expect(options.headers!.Authorization==='Bearer fixture');
   if(path==='/rest/v1/profiles'){
    phase('consent');
    expect(u.searchParams.get('id')==='eq.'+a.id);
    const {data,error}=await client.from('profiles').select('ai_processing_consent,ai_processing_consent_version,memory_enabled').eq('id',a.id);
    expect(!error&&data?.length===1);
    return Response.json(data);
   }
   const row=options.body?JSON.parse(options.body):null;
   if(path==='/rest/v1/rate_limit_buckets'){
    phase(!row?'rate_read':options.method==='POST'?'rate_add':'rate_refill');
    if(!row){
     expect(u.searchParams.get('identifier')==='eq.'+a.id);
     const values=await tx`select tokens::float8 tokens,last_refill_at from public.rate_limit_buckets
      where identifier=${a.id} and endpoint='intelligence'`;
     return Response.json(values);
    }
    let rows;
    if(options.method==='POST'){
     expect(row.identifier===a.id&&row.endpoint==='intelligence');
     rows=await tx`insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at)
      values(${a.id},'intelligence',${row.tokens},${row.last_refill_at}) returning tokens::float8 tokens`;
    }else{
     expect(options.method==='PATCH'&&u.searchParams.get('identifier')==='eq.'+a.id);
     const old=(key:string)=>u.searchParams.get(key)!.slice(3);
     rows=await tx`update public.rate_limit_buckets set tokens=${row.tokens},last_refill_at=${row.last_refill_at}
      where identifier=${a.id} and endpoint='intelligence' and tokens=${old('tokens')}
      and last_refill_at=${old('last_refill_at')} returning tokens::float8 tokens`;
    }
    return Response.json(rows);
   }
   if(path==='/rest/v1/rpc/billing_reserve_session_ask'){
    phase('reserve');
    expect(row.p_account===a.id&&row.p_session===sid&&row.p_aal2===false&&row.p_advanced===true);
    const [v]=await tx`select public.billing_reserve_session_ask(${a.id},${sid},false,true) result`;
    expect(v.result==='allowed');
    reserved++;
    if(withdraw){phase('withdraw');await change(false);}
    return Response.json(v.result);
   }
   if(path==='/rest/v1/rpc/billing_check_active_session'){
    expect(row.p_account===a.id&&row.p_session===sid);
    phase('session_check');
    const [v]=await tx`select public.billing_check_active_session(${a.id},${sid}) result`;
    expect(v.result===true);
    checked++;
    return Response.json(v.result);
   }
   phase('log_privacy');
   expect(![a.id,b.id,token,first,other,question,reply].some(x=>options.body!.includes(x)));
   if(path==='/rest/v1/ai_usage_log'){
    phase('usage');
    expect(row.success===true&&!row.user_id&&!row.session_id);
    const [v]=await tx`insert into public.ai_usage_log(provider,model,input_tokens,output_tokens,retrieval_operations,
     request_latency_ms,success,error_code) values(${row.provider},${row.model},${row.input_tokens},${row.output_tokens},
     ${row.retrieval_operations},${row.request_latency_ms},true,null) returning user_id is null and session_id is null as ok`;
    expect(v.ok===true);usage++;
   }else if(path==='/rest/v1/audit_trail'){
    phase('audit');
    expect(row.retrieved_source_ids.length===0&&row.validators_failed.length===0);
    const [v]=await tx`insert into public.audit_trail(query_id,model_version,retrieved_source_ids,validators_passed,
     validators_failed,response_version,provider,confidence_state,source_unavailable,warnings)
     select query_id,model_version,retrieved_source_ids,validators_passed,validators_failed,response_version,provider,
     confidence_state,source_unavailable,warnings from jsonb_populate_record(null::public.audit_trail,${JSON.stringify(row)}::text::jsonb)
     returning query_id`;
    phase('audit_match');
    expect(v.query_id===row.query_id);audited++;
   }else throw Error('route denied');
   return new Response(null,{status:201});
  };
  const handler=askFixture(async(...args:[string,TransportOptions])=>{
   try{return await transport(...args)}catch(e){invalid=true;throw e}
  });
  const response=await handler(new Request('https://fixture.invalid/',{
   method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
   body:JSON.stringify({question,response_language:spanish?'Spanish':'English',conversation_history:[],
    theological_depth:'deep_study',owner:true,account:b.id,session_id:sid===first?other:first})
  }));
  expect(!invalid);
  phase('validate_reply');
  const result=await response.json();
  if(response.status===200)expect(result.answer_summary===reply&&result.validation_passed===true&&
   result.automatic_reflection_retry_allowed===false&&!result.is_development_mode);
  phase(response.status===200?'balance':'request_stop');
  return response.status===200?'accepted':result.error;
 };
 progress('ask_english');
 expect(await invoke(a.c,first,false,false)==='accepted'&&(await balance(a.id,other)).remaining===48);
 progress('ask_spanish');
 expect(await invoke(second,other,true,false)==='accepted'&&(await balance(a.id,first)).remaining===47);
 expect(audited===2&&usage===2&&checked===8&&generated===2&&reserved===2);
 checks.push('two_languages_real_auth_reservations_and_rolled_back_private_logs');
 progress('ask_withdraw');
 expect(await invoke(second,other,true,true)==='ask_settings_changed');
 expect((await balance(a.id,first)).remaining===46);
 expect(await invoke(a.c,first,false,false)==='ai_consent_required');
 expect((await balance(a.id,other)).remaining===46);
 expect(audited===2&&usage===2&&checked===10&&generated===2&&reserved===3);
 checks.push('withdrawal_after_reservation_stops_send_and_blocks_next_attempt');
}
