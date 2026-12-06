import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import nodemailer from "npm:nodemailer@10.6.3";
import {renderBrandedOwnerEmail,validMailingAddress} from "./template.ts";

const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"};
const reply=(data:Record<string,unknown>,status=200)=>new Response(JSON.stringify(data),{status,headers});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,"0")).join("");
type Outcome="accepted"|"failed"|"unknown";
type Claim={id:string;destination:string;language:"en"|"es";title:string;body:string;token:string};

async function deliver(c:Claim,address:string,password:string):Promise<Outcome>{
 if(!/^[^\s,;<>@"\\]+@[^\s,;<>@"\\]+\.[^\s,;<>@"\\]+$/.test(c.destination))return "failed";
 const msg=renderBrandedOwnerEmail({title_en:c.title,title_es:c.title,body_en:c.body,body_es:c.body},c.language,address,c.token);
 const transport=nodemailer.createTransport({host:"smtp.gmail.com",port:465,secure:true,auth:{user:"solapath.team@gmail.com",pass:password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,logger:false,debug:false,tls:{minVersion:"TLSv1.2",rejectUnauthorized:true}});
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const info=await Promise.race([transport.sendMail({from:{name:"SOLAPATH",address:"solapath.team@gmail.com"},to:{name:"",address:c.destination},replyTo:"solapath.team@gmail.com",subject:msg.subject,html:msg.html,text:msg.text,disableFileAccess:true,disableUrlAccess:true}),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{try{transport.close();}finally{reject(new Error("deadline"));}},25000);})]);
  return Array.isArray(info.accepted)&&info.accepted.some((x:unknown)=>typeof x==="string"&&x.toLowerCase()===c.destination.toLowerCase())?"accepted":"unknown";
 }catch(err){return (err as {code?:string})?.code==="EAUTH"?"failed":"unknown";}
 finally{clearTimeout(timer);try{transport.close();}catch{/* no retry */}}
}

async function readSmallBody(req:Request):Promise<string|null>{
 const length=req.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>1024))return null;
 if(!req.body)return null;
 const reader=req.body.getReader(),decoder=new TextDecoder();let size=0,result="";
 try{while(true){const {done,value}=await reader.read();if(done)return result+decoder.decode();size+=value.byteLength;if(size>1024){await reader.cancel();return null;}result+=decoder.decode(value,{stream:true});}}
 finally{reader.releaseLock();}
}

Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 const auth=req.headers.get("authorization")||"";
 if(!auth.startsWith("Bearer ")||auth.length>8192)return reply({error:"unauthorized"},401);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!secret)return reply({error:"configuration_unavailable"},503);
 const caller=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
 const service=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:userData,error:userError}=await caller.auth.getUser(auth.slice(7));
  const owner=userData?.user?.id;
  if(userError||!owner)return reply({error:"unauthorized"},401);
  const {data:status,error:statusError}=await caller.rpc("communication_branded_owner_status");
  if(statusError||status?.bulk_enabled!==false)return reply({error:"owner_mfa_required"},403);
  const raw=await readSmallBody(req);if(raw===null)return reply({error:"invalid_request"},400);
  let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{return reply({error:"invalid_request"},400);}
  if(!body||typeof body!=="object"||Array.isArray(body))return reply({error:"invalid_request"},400);
  const address=(Deno.env.get("SOLAPATH_ANNOUNCEMENT_MAILING_ADDRESS")||"").trim();
  const password=(Deno.env.get("WELCOME_GMAIL_APP_PASSWORD")||"").replace(/\s/g,"");
  const configured=validMailingAddress(address)&&/^[a-zA-Z0-9]{16}$/.test(password);
  const hash=configured?await digest(address):null;
  const keys=Object.keys(body).sort().join(",");
  const config={configured,mailing_address:configured?address:null,footer_hash:hash};
  if(body.action==="status"&&keys==="action")return reply({...status,...config});
  if(body.action==="pause"&&keys==="action"){
   const {data,error}=await caller.rpc("communication_branded_owner_pause");
   return error||data?.armed!==false?reply({error:"pause_unconfirmed"},503):reply({...data,...config});
  }
  if(!configured||!hash)return reply({error:"approved_mailing_address_or_transport_required"},409);
  if(body.confirm!==true||body.footer_hash!==hash)return reply({error:"explicit_footer_confirmation_required"},400);
  if(body.action==="arm"&&keys==="action,confirm,footer_hash"){
   const {data,error}=await caller.rpc("communication_branded_owner_arm",{p_confirm:true,p_footer_hash:hash});
   return error||data?.armed!==true?reply({error:"arm_unconfirmed"},409):reply({...data,...config});
  }
  if(body.action!=="send"||keys!=="action,confirm,draft_id,footer_hash,language,revision"||typeof body.draft_id!=="string"||!uuid.test(body.draft_id)||typeof body.revision!=="number"||!Number.isSafeInteger(body.revision)||body.revision<1||(body.language!=="en"&&body.language!=="es"))return reply({error:"invalid_request"},400);
  const {data:reservation,error:reserveError}=await caller.rpc("communication_branded_owner_reserve",{p_draft_id:body.draft_id,p_revision:body.revision,p_language:body.language,p_confirm:true,p_footer_hash:hash});
  if(reserveError?.message==="unresolved_owner_test")return reply({error:"unresolved_owner_test"},409);
  if(reserveError||typeof reservation?.id!=="string"||!uuid.test(reservation.id))return reply({error:"reservation_unconfirmed_check_history"},409);
  if(reservation.created!==true)return reply({status:reservation.status,duplicate:true,bulk_enabled:false});
  const {data:claim,error:claimError}=await service.rpc("communication_branded_owner_claim",{p_id:reservation.id,p_owner_id:owner,p_footer_hash:hash});
  if(claimError)return reply({error:"claim_unconfirmed_check_history"},503);
  if(!claim)return reply({status:"unknown",duplicate:false,bulk_enabled:false}); // Consult durable history; no retry.
  let outcome:Outcome="unknown";
  const c=claim as Claim;
  try{if(c.id===reservation.id&&typeof c.destination==="string"&&typeof c.token==="string"&&typeof c.title==="string"&&typeof c.body==="string"&&(c.language==="en"||c.language==="es"))outcome=await deliver(c,address,password);}catch{/* never retry an uncertain attempt */}
  const {data:recorded,error:recordError}=await service.rpc("communication_branded_owner_record",{p_id:reservation.id,p_owner_id:owner,p_status:outcome});
  return reply({status:recordError||recorded!==true?"unknown":outcome,duplicate:false,bulk_enabled:false});
 }catch{return reply({error:"request_unconfirmed_check_history"},503);}
});
