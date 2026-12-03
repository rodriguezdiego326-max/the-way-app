import {SENDER} from './templates.mjs';
export function rpcAdapter(url,key,fetcher=fetch,timeoutMs=10000){
 return async(fn,args)=>{
  if(!['claim_welcome_email','authorize_welcome_email','record_welcome_email'].includes(fn))throw new Error('invalid_rpc');
  const controller=new AbortController();let timer;
  try{
   return await Promise.race([(async()=>{
    const response=await fetcher(`${url}/rest/v1/rpc/${fn}`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify(args),signal:controller.signal});
    if(!response.ok)throw new Error('rpc_failed');
    return await response.json();
   })(),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('rpc_deadline'));},timeoutMs);})]);
  }finally{clearTimeout(timer);}
 };
}
export function smtpAdapter(password,makeTransport,timeoutMs=25000){
 return async(mail)=>{
  let transport,timer;
  try{
   transport=makeTransport({host:'smtp.gmail.com',port:465,secure:true,
    auth:{user:SENDER,pass:password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
    logger:false,debug:false,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
   const info=await Promise.race([transport.sendMail(mail),new Promise((_,reject)=>{
    timer=setTimeout(()=>{try{transport.close();}catch{}reject(new Error('smtp_deadline'));},timeoutMs);
   })]);
   if(Array.isArray(info?.accepted)&&info.accepted.some(x=>typeof x==='string'&&x.toLowerCase()===mail.to.address.toLowerCase()))return 'accepted';
   return 'unknown';
  }catch(error){
   // Only explicit SMTP rejection proves failure; all transport ambiguity is unknown.
   return Number.isInteger(error?.responseCode)&&error.responseCode>=400&&error.responseCode<=599?'failed':'unknown';
  }finally{clearTimeout(timer);try{transport?.close();}catch{}}
 };
}
