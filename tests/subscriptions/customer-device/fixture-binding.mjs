// Read-only, live HTTPS verifier for already provisioned disposable fixtures.
// Never creates an account, changes household membership, or signs a package.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest} from './signing/fixture-binding.mjs';
export const ORIGIN='https://axlfbhiedcrefyffmfvs.supabase.co';
const marker='customer-device-qualification-v1';
const email=/^solapath-owner-features-[a-z0-9-]{8,70}@example\.invalid$/;
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const keyPattern=/^sb_publishable_[A-Za-z0-9_-]{12,300}$/;
const tokenPattern=/^[\w-]+\.[\w-]+\.[\w-]+$/;
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).sort().join()===keys.slice().sort().join();
const assert=(condition)=>{if(!condition)throw Error('fixture_binding_refused');};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sorted=x=>x.slice().sort();
const equal=(a,b)=>JSON.stringify(sorted(a))===JSON.stringify(sorted(b));
export function configuration(input,key,now){
 assert(exact(input,['fixtures','familyId','openedAt','expiresAt','runId'])&&
  /^[a-z0-9-]{8,30}$/.test(input.runId)&&uuid.test(input.familyId)&&
  Array.isArray(input.fixtures)&&input.fixtures.length===2&&
  Number.isSafeInteger(input.openedAt)&&Number.isSafeInteger(input.expiresAt)&&input.openedAt<=now&&now<input.expiresAt&&
  input.expiresAt-input.openedAt<=2*60*60*1000&&
  keyPattern.test(key)&&!/(offline|invalid|synthetic)/i.test(key));
 for(const f of input.fixtures){
  assert(exact(f,['email','id','token','role','language'])&&email.test(f.email)&&
   f.email.startsWith('solapath-owner-features-'+input.runId+'-')&&uuid.test(f.id)&&
   tokenPattern.test(f.token)&&f.token.length<=12000&&['OWNER','ADULT'].includes(f.role)&&['en','es'].includes(f.language));
 }
 assert(new Set(input.fixtures.map(f=>f.email)).size===2&&new Set(input.fixtures.map(f=>f.id)).size===2&&
  new Set(input.fixtures.map(f=>f.token)).size===2&&equal(input.fixtures.map(f=>f.role),['OWNER','ADULT'])&&equal(input.fixtures.map(f=>f.language),['en','es']));
 return {fixtures:Object.fromEntries(input.fixtures.slice().sort((a,b)=>a.email.localeCompare(b.email)).map(f=>[f.email,f.id])),
   families:{[input.familyId]:sorted(input.fixtures.map(f=>f.id))}};
}
function claims(token,id,now){
 let c;
 try{c=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'))}catch{assert(false)}
 assert(c?.sub===id&&c.role==='authenticated'&&uuid.test(c.session_id)&&
  Number.isSafeInteger(c.exp)&&c.exp>Math.floor(now/1000)+60&&c.app_metadata?.solapath_fixture===marker);
 return c.session_id;
}
const allowedPath=(path,query='')=>ORIGIN+path+query;
const query=(values)=>'?'+new URLSearchParams(values).toString();
export async function verifyBinding(input,key,request=fetch,clock=Date.now){
 const now=clock(),config=configuration(input,key,now),owner=input.fixtures.find(f=>f.role==='OWNER');
 const sessionIds=new Set(),passed=[],fixtures=[];
 async function read(path,params,token){
  assert(clock()<input.expiresAt);
  const url=allowedPath(path,params?query(params):'');
  const res=await request(url,{method:'GET',headers:{apikey:key,...(token?{authorization:'Bearer '+token}:{})},
    redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});
  assert(res?.status===200&&res.url===url&&!res.redirected);
  const raw=await res.text();assert(Buffer.byteLength(raw)<=65536);
  return JSON.parse(raw);
 }
 const settings=await read('/auth/v1/settings');assert(settings?.external?.email===true);passed.push('public-key-email-auth');
 for(const f of input.fixtures){
  const sid=claims(f.token,f.id,clock());assert(!sessionIds.has(sid));sessionIds.add(sid);
  const u=await read('/auth/v1/user',null,f.token);
  assert(u?.id===f.id&&u.email===f.email&&u.app_metadata?.solapath_fixture===marker&&
   Number.isSafeInteger(Date.parse(u.created_at))&&Date.parse(u.created_at)<=input.openedAt&&input.openedAt-Date.parse(u.created_at)<=24*60*60*1000);
  passed.push(f.role+'-verified-auth');
  const rows=await read('/rest/v1/profiles',{select:'id,app_language',id:'eq.'+f.id},f.token);
  assert(Array.isArray(rows)&&rows.length===1&&rows[0].id===f.id&&rows[0].app_language===f.language);
  const peer=input.fixtures.find(x=>x.id!==f.id);
  const denied=await read('/rest/v1/profiles',{select:'id',id:'eq.'+peer.id},f.token);
  assert(Array.isArray(denied)&&denied.length===0);passed.push(f.role+'-own-profile-peer-denied');
  fixtures.push({id:f.id,email:f.email,createdAt:Date.parse(u.created_at),authVerified:true,profileVerified:true,marker});
  const family=await read('/rest/v1/family_profiles',{select:'id,profile_id',id:'eq.'+input.familyId},f.token);
  assert(Array.isArray(family)&&family.length===1&&family[0].id===input.familyId&&family[0].profile_id===owner.id);
  const members=await read('/rest/v1/family_account_memberships',{select:'family_profile_id,profile_id,role',family_profile_id:'eq.'+input.familyId},f.token);
  assert(Array.isArray(members)&&members.length===2&&members.every(m=>m.family_profile_id===input.familyId&&input.fixtures.some(x=>x.id===m.profile_id&&x.role===m.role))&&
     equal(members.map(m=>m.profile_id),input.fixtures.map(x=>x.id)));
  passed.push(f.role+'-exact-household');
 }
 assert(clock()<input.expiresAt);
 const bytes=Buffer.from(JSON.stringify(config));
 return {bytes,receipt:{status:'VERIFIED_DISPOSABLE_FIXTURE_BINDING',source:'actual-signed-staging-auth-and-rest',origin:ORIGIN,runId:input.runId,
   verifiedAt:clock(),expiresAt:input.expiresAt,configSha256:sha(bytes),configurationSha256:digest(config),issuedAt:input.openedAt,fixtures:fixtures.sort((a,b)=>a.email.localeCompare(b.email)),families:config.families,keySha256:sha(Buffer.from(key)),fixtureCount:2,familyCount:1,checks:passed,
   createdAccounts:false,signed:false,uploaded:false}};
}
async function main(){
 const [configPath,receiptPath]=process.argv.slice(2);
 assert(process.argv.length===4&&configPath&&receiptPath&&resolve(configPath)!==resolve(receiptPath));
 // Private mode: stdin carries the two short-lived access tokens. Never emit
 // them, the key, or the entire input in errors or artifacts.
 const input=JSON.parse(readFileSync(0,'utf8'));
 const key=process.env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY;
 const {bytes,receipt}=await verifyBinding(input,key);
 writeFileSync(configPath,bytes,{mode:0o600,flag:'wx'});
 writeFileSync(receiptPath,JSON.stringify(receipt,null,2)+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify({status:receipt.status,fixtureCount:2,familyCount:1,checks:receipt.checks.length,signed:false,uploaded:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Disposable fixture binding refused');process.exitCode=1});

