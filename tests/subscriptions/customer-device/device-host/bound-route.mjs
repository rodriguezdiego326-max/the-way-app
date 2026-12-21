// Temporary fixture-only Staging gate. Deploy each exact reviewed handler
// separately with platform JWT verification ON. No public customer routing.
const ORIGIN='https://axlfbhiedcrefyffmfvs.supabase.co';
const MARKER='customer-device-qualification-v1';
const ROUTES=['the-way-intelligence','memory-retrieval','delete-account'];
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const EMAIL=/^solapath-owner-features-[a-z0-9-]{8,70}@example\.invalid$/;
const exact=(r,keys)=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).sort().join(',')===[...keys].sort().join(',');
const need=(ok)=>{if(!ok)throw Error('fixture_route_closed')};
const deny=(code=403)=>Response.json({error:'qualification_closed'},{status:code,headers:{'Cache-Control':'no-store'}});
export function fixtureRoute(binding,route,{lookup,handle,now=Date.now,projectOrigin=ORIGIN}){
 need(projectOrigin===ORIGIN&&ROUTES.includes(route)&&exact(binding,['project','route','marker','issuedAt','expiresAt','fixtures','releaseEnabled','providerCalls','familyMutations']));
 need(binding.project==='axlfbhiedcrefyffmfvs'&&binding.route===route&&binding.marker===MARKER&&binding.releaseEnabled===false&&binding.providerCalls===0&&binding.familyMutations===false);
 need(Number.isSafeInteger(binding.issuedAt)&&Number.isSafeInteger(binding.expiresAt)&&binding.expiresAt>binding.issuedAt&&binding.expiresAt-binding.issuedAt<=24*3600*1000);
 need(Array.isArray(binding.fixtures)&&binding.fixtures.length>=1&&binding.fixtures.length<=3&&binding.fixtures.every(f=>exact(f,['id','email','createdAt'])&&UUID.test(f.id)&&EMAIL.test(f.email)&&Number.isSafeInteger(f.createdAt)&&f.createdAt<=binding.issuedAt&&binding.issuedAt-f.createdAt<=24*3600*1000));
 const fixtures=new Map(binding.fixtures.map(f=>[f.id,Object.freeze({...f})]));
 need(fixtures.size===binding.fixtures.length&&new Set(binding.fixtures.map(f=>f.email)).size===fixtures.size);
 const open=()=>{const t=now();return Number.isSafeInteger(t)&&t>=binding.issuedAt&&t<binding.expiresAt;};
 return async req=>{
  const token=req.headers.get('authorization')??'';
  if(!open()||req.method!=='POST'||new URL(req.url).search||!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')??''))return deny();
  if(!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(token)||token.length>12000)return deny(401);
  try{
   const u=await lookup(token);
   const f=fixtures.get(u?.id);
   if(!f||u?.email!==f.email||u?.app_metadata?.solapath_fixture!==MARKER||Date.parse(u.created_at)!==f.createdAt||!open())return deny(403);
   // No substitution of request subject. The real handler independently checks
   // active session, closure, ownership and consent and performs own validation.
   return await handle(req);
  }catch{return deny(503)}
 };
}
export function authLookup(publicKey,fetcher=fetch){
 need(typeof publicKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(publicKey));
 return async token=>{
  const url=ORIGIN+'/auth/v1/user';
  const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(3000),headers:{authorization:token,apikey:publicKey}});
  if(r.status!==200||r.redirected||r.url!==url)return null;
  return r.json();
 };
}
