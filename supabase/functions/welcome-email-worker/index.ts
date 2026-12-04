import nodemailer from 'npm:nodemailer@10.6.3';
import { timingSafeEqual, createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { runOne } from './core.mjs';

function reply(body:object,status=200){
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
function configuredKey(req:Request):string|null {
  const candidate=req.headers.get('apikey')||'';
  if(!candidate.startsWith('sb_secret_')||candidate.length>512)return null;
  try {
    const keys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
    if(!keys||typeof keys!=='object'||Array.isArray(keys))return null;
    const supplied=Buffer.from(candidate);
    for(const key of Object.values(keys)){
      if(typeof key!=='string'||!key.startsWith('sb_secret_'))continue;
      const expected=Buffer.from(key);
      if(supplied.length===expected.length&&timingSafeEqual(supplied,expected))return key;
    }
  } catch { /* Invalid key configuration: fail closed without logging secrets. */ }
  return null;
}
function schedulerKey(req:Request):{key:string,minute:number}|null {
  const raw=req.headers.get('x-solapath-tick')||'';
  const signature=req.headers.get('x-solapath-signature')||'';
  if(!/^[0-9]{1,12}$/.test(raw)||!/^[0-9a-f]{64}$/.test(signature))return null;
  const minute=Number(raw), now=Math.floor(Date.now()/60000);
  if(!Number.isSafeInteger(minute)||String(minute)!==raw||minute<now-1||minute>now)return null;
  try {
    const keys=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
    if(!keys||typeof keys!=='object'||Array.isArray(keys))return null;
    const supplied=Buffer.from(signature,'hex');
    for(const key of Object.values(keys)){
      if(typeof key!=='string'||!key.startsWith('sb_secret_'))continue;
      const expected=createHmac('sha256',key).update('solapath:welcome-email-worker:v1:tmdozaxdvammarxsxjai:'+raw).digest();
      if(timingSafeEqual(supplied,expected))return {key,minute};
    }
  }catch{ /* Invalid scheduler authentication: fail closed. */ }
  return null;
}
Deno.serve(async(req:Request)=>{
  if(req.method!=='POST')return reply({error:'method_not_allowed'},405);
  const manualKey=configuredKey(req);
  const tick=manualKey?null:schedulerKey(req);
  const key=manualKey||tick?.key;
  if(!key)return reply({error:'forbidden'},403);
  const url=Deno.env.get('SUPABASE_URL');
  const password=(Deno.env.get('WELCOME_GMAIL_APP_PASSWORD')||'').replace(/\s/g,'');
  if(!url||!/^[a-zA-Z0-9]{16}$/.test(password))return reply({ok:false,status:'configuration_invalid',accepted:0},503);
  const rpc=async(name:string,args:object)=>{
    const res=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error('database_rpc_failed');
    return await res.json();
  };
  const send=async(mail:Record<string,unknown>)=>{
    const transport=nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth:{user:'solapath.team@gmail.com',pass:password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      const info=await Promise.race([transport.sendMail(mail),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{try{transport.close();}finally{reject(Error('deadline'));}},25000);})]);
      return Array.isArray(info.accepted)&&info.accepted.some((a:unknown)=>typeof a==='string'&&a.toLowerCase()===String(mail.to).toLowerCase())?'accepted':'unknown';
    } catch(e) {return (e as {code?:string})?.code==='EAUTH'?'failed':'unknown';}
    finally {clearTimeout(timer);try{transport.close();}catch{ /* Best-effort cleanup must not override the delivery result. */ }}
  };
  try {
    if(tick&&await rpc('consume_welcome_email_tick',{p_minute:tick.minute})!==true)
      return reply({ok:true,status:'duplicate_tick',accepted:0});
    const result=await runOne(rpc,send,Deno.env.get('WELCOME_EMAIL_TEST_RECIPIENT'));return reply(result,result.ok?200:503);}
  catch {return reply({ok:false,status:'worker_error_do_not_retry_immediately',accepted:null},503);}
});
