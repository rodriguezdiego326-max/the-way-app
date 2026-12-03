import nodemailer from 'npm:nodemailer@10.6.3';
import { timingSafeEqual } from 'node:crypto';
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
  } catch {}
  return null;
}
Deno.serve(async(req:Request)=>{
  if(req.method!=='POST')return reply({error:'method_not_allowed'},405);
  const key=configuredKey(req);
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
    finally {clearTimeout(timer);try{transport.close();}catch{}}
  };
  try {const result=await runOne(rpc,send,Deno.env.get('WELCOME_EMAIL_TEST_RECIPIENT'));return reply(result,result.ok?200:503);}
  catch {return reply({ok:false,status:'worker_error_do_not_retry_immediately',accepted:null},503);}
});
