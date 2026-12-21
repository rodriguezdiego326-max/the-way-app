// Reviewable Edge wrapper, exact short-lived device identities only.
// Each deployed handler must independently enforce active session, consent,
// deletion and provider fences. Origin is not an authentication boundary.
const PROJECT='https://axlfbhiedcrefyffmfvs.supabase.co';
const NATIVE='capacitor://localhost';
const MARKER='customer-device-qualification-v1';
const ROUTES=['the-way-intelligence','memory-retrieval','delete-account'];
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const EMAIL=/^solapath-owner-features-[a-z0-9-]{8,70}@example\.invalid$/;
const TOK=/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/;
const HEADERS=['authorization','apikey','content-type','x-client-info'];
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join()===keys.slice().sort().join();
const cors=()=>({'Access-Control-Allow-Origin':NATIVE,'Access-Control-Allow-Methods':'POST, OPTIONS',
 'Access-Control-Allow-Headers':HEADERS.join(', '),'Access-Control-Max-Age':'0','Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers','Cache-Control':'no-store'});
const deny=(origin,status=403)=>Response.json({error:'qualification_closed'},{status,headers:origin===NATIVE?cors():{'Cache-Control':'no-store','Vary':'Origin'}});
function configOkay(binding,now){
 return exact(binding,['project','route','marker','issuedAt','expiresAt','fixtures','releaseEnabled','providerCalls','familyMutations'])&&
  binding.project==='axlfbhiedcrefyffmfvs'&&binding.marker===MARKER&&binding.releaseEnabled===false&&binding.providerCalls===0&&binding.familyMutations===false&&
  ROUTES.includes(binding.route)&&Number.isSafeInteger(binding.issuedAt)&&Number.isSafeInteger(binding.expiresAt)&&binding.issuedAt<=now&&now<binding.expiresAt&&
  binding.expiresAt-binding.issuedAt<=2*60*60*1000&&Array.isArray(binding.fixtures)&&binding.fixtures.length===2&&
  binding.fixtures.every(f=>exact(f,['id','email','createdAt'])&&EMAIL.test(f.email)&&UUID.test(f.id)&&Number.isSafeInteger(f.createdAt)&&
   f.createdAt<=binding.issuedAt&&binding.issuedAt-f.createdAt<=24*60*60*1000)&&
  new Set(binding.fixtures.map(f=>f.id)).size===2&&new Set(binding.fixtures.map(f=>f.email)).size===2;
}
export function createDeviceRoute({binding,handle,authKey,project,request=fetch,clock=Date.now}){
 return async req=>{
  const origin=req.headers.get('origin');
  if(project!==PROJECT||origin!==NATIVE||!configOkay(binding,clock()))return deny(origin);
  const url=new URL(req.url);
  if(url.search||url.hash||!['/'+binding.route,'/functions/v1/'+binding.route].includes(url.pathname))return deny(origin);
  if(req.method==='OPTIONS'){
   const method=req.headers.get('access-control-request-method');
   const headers=(req.headers.get('access-control-request-headers')??'').split(',').map(x=>x.trim().toLowerCase());
   if(method!=='POST'||!headers.includes('authorization')||!headers.includes('apikey')||headers.some(h=>!HEADERS.includes(h))||new Set(headers).size!==headers.length)return deny(origin);
   return new Response(null,{status:204,headers:cors()});
  }
  if(req.method!=='POST'||!/^application\/json(?:\s*;.*)?$/i.test(req.headers.get('content-type')??''))return deny(origin);
  const token=req.headers.get('authorization')??'';
  if(!TOK.test(token)||token.length>12000)return deny(origin,401);
  if(typeof authKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(authKey)||/(offline|invalid|synthetic)/i.test(authKey))return deny(origin,503);
  try{
   const raw=await req.clone().text();if(new TextEncoder().encode(raw).length>64000)return deny(origin,413);
   const body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))return deny(origin,400);
   const authUrl=PROJECT+'/auth/v1/user';
   const result=await request(authUrl,{method:'GET',headers:{authorization:token,apikey:authKey},
      redirect:'error',credentials:'omit',signal:AbortSignal.timeout(3000)});
   if(result.status!==200||result.url!==authUrl||result.redirected)return deny(origin,401);
   const user=await result.json();
   const member=binding.fixtures.find(f=>f.id===user?.id);
   if(!member||member.email!==user.email||Date.parse(user.created_at)!==member.createdAt||
    user.app_metadata?.solapath_fixture!==MARKER||!configOkay(binding,clock()))return deny(origin);
   const response=await handle(req);
   if(!(response instanceof Response)||!configOkay(binding,clock()))return deny(origin);
   const h=new Headers(response.headers);
   for(const k of [...h.keys()])if(k.startsWith('access-control-')||['set-cookie','location'].includes(k))h.delete(k);
   for(const [k,v] of Object.entries(cors()))h.set(k,v);
   if(response.status>=300&&response.status<400)return deny(origin);
   return new Response(response.body,{status:response.status,headers:h});
  }catch{return deny(origin,503)}
 };
}

