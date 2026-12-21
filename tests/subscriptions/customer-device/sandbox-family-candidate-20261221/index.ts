// REVIEW-ONLY Edge entrypoint. Deploy under a NEW dedicated slug with verify_jwt:true.
// No config or new run exists until separate signed-device preparation is complete.
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import postgres from 'npm:postgres@3.4.7';
import {Environment} from 'npm:@apple/app-store-server-library@3.1.0';
import {SignedDataVerifier} from './apple-verifier.mjs';
import {appleRootG3} from './appleRoot.ts';
import {X509Certificate} from './crypto-compat.ts';
import {createStagingEnvironment} from './staging-lock.ts';
import {scopedSandbox,PROJECT,BUNDLE,UUID} from './handler.mjs';
const env=createStagingEnvironment(Deno.env);
const url=env.get('SUPABASE_URL'),anon=env.get('SUPABASE_ANON_KEY'),db=env.get('SUPABASE_DB_URL');
const run=env.get('SOLAPATH_SANDBOX_FAMILY_QUAL_RUN_ID');
if(url!==PROJECT||!anon||!db||!run||!UUID.test(run))throw Error('qualification_closed');
const root=Buffer.from(appleRootG3,'base64');
if(createHash('sha256').update(root).digest('hex')!=='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179')throw Error('invalid_trust_root');
const certificate=new X509Certificate(root);
if(!certificate.verify(certificate.publicKey)||!certificate.raw.equals(root))throw Error('certificate_runtime_unavailable');
const apple=new SignedDataVerifier([root],true,Environment.SANDBOX,BUNDLE,undefined);
const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(u,i)=>{
 const target=new URL(u instanceof Request?u.url:String(u));if(target.origin!==PROJECT||target.pathname!=='/auth/v1/user')throw Error('auth_egress_denied');
 return fetch(u,{...i,redirect:'error',signal:AbortSignal.timeout(5000)});
}}});
const sql=postgres(db,{prepare:false,max:1,connect_timeout:5,idle_timeout:5,onnotice:()=>{},connection:{statement_timeout:5000,lock_timeout:1500}});
Deno.serve(scopedSandbox({
 run,project:url,
 authenticate:async (token:string)=>{
  const {data,error}=await auth.auth.getUser(token);
  if(error||!data.user)return null;
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
  if(claims.iss!==url+'/auth/v1'||claims.sub!==data.user.id||claims.role!=='authenticated'||!UUID.test(claims.session_id)
     ||!Number.isSafeInteger(claims.exp)||claims.exp*1000<=Date.now())return null;
  return {account:data.user.id,session:claims.session_id};
 },
 verify:(jws:string)=>apple.verifyAndDecodeTransaction(jws),
 dispatch:async (scope:string,actor:{account:string;session:string},action:string,proof:Record<string,unknown>|null)=>{
  if(scope!==run)throw Error('scope_mismatch');
  const [r]=await sql`select solapath_sandbox_family_qual.dispatch(${scope}::uuid,${actor.account}::uuid,${actor.session}::uuid,${action},${proof===null?null:JSON.stringify(proof)}::jsonb) as result`;
  return r?.result;
 }
}));
