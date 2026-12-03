import nodemailer from 'npm:nodemailer@10.6.3';
import {authorized} from './auth.mjs';
import {dispatch} from './worker.mjs';
import {rpcAdapter,smtpAdapter} from './adapters.mjs';

Deno.serve(async(req:Request)=>{
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(req.method!=='POST')return reply({error:'method_not_allowed'},405);
 if(!authorized(req.headers,Deno.env.get('SUPABASE_SECRET_KEYS')))return reply({error:'forbidden'},403);
 const password=(Deno.env.get('WELCOME_GMAIL_APP_PASSWORD')||'').replace(/\s/g,'');
 const url=Deno.env.get('SUPABASE_URL');
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!/^[a-zA-Z0-9]{16}$/.test(password)||url!=='https://tmdozaxdvammarxsxjai.supabase.co'||!key)
  return reply({ok:false,status:'server_configuration_invalid'},503);
 try{
  const result=await dispatch(rpcAdapter(url,key),smtpAdapter(password,(options:object)=>nodemailer.createTransport(options)));
  return reply(result,result.ok?200:503);
 }catch{return reply({ok:false,status:'worker_failed'},503);}
});
