// REVIEW ONLY: isolated Sandbox callback, verify_jwt:false only for signed Apple notices.
import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';
import postgres from 'npm:postgres@3.4.7';
import {Environment} from 'npm:@apple/app-store-server-library@3.1.0';
import {SignedDataVerifier} from './apple-verifier.mjs';
import {appleRootG3} from './appleRoot.ts';
import {X509Certificate} from './crypto-compat.ts';
import {createStagingEnvironment} from './staging-lock.ts';
import {PROJECT,BUNDLE,UUID} from './handler.mjs';
import {makeNoticeHandler} from './notification-handler.mjs';
const env=createStagingEnvironment(Deno.env);
const run=env.get('SOLAPATH_SANDBOX_FAMILY_QUAL_RUN_ID'),owner=env.get('SOLAPATH_SANDBOX_FAMILY_QUAL_OWNER_ID'),capabilityDigest=env.get('SOLAPATH_SANDBOX_FAMILY_NOTICE_CAP_SHA256');
const db=env.get('SUPABASE_DB_URL');
if(env.get('SUPABASE_URL')!==PROJECT||!db||!UUID.test(run??'')||!UUID.test(owner??'')||!/^[0-9a-f]{64}$/.test(capabilityDigest??''))throw Error('notification_closed');
const root=Buffer.from(appleRootG3,'base64');
if(createHash('sha256').update(root).digest('hex')!=='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179')throw Error('invalid_trust_root');
const cert=new X509Certificate(root);
if(!cert.verify(cert.publicKey)||!cert.raw.equals(root))throw Error('certificate_runtime_unavailable');
const apple=new SignedDataVerifier([root],true,Environment.SANDBOX,BUNDLE,undefined);
const sql=postgres(db,{prepare:false,max:1,connect_timeout:5,idle_timeout:5,onnotice:()=>{},connection:{statement_timeout:5000,lock_timeout:1500}});
Deno.serve(makeNoticeHandler({
 run,owner,capabilityDigest,
 allocate:async(scope:string)=>{if(scope!==run)return false;const [r]=await sql`select solapath_sandbox_family_qual.notice_gate(${scope}::uuid,true) as ok`;return r?.ok===true;},
 verifyNotice:(jws:string)=>apple.verifyAndDecodeNotification(jws),
 verifyTransaction:(jws:string)=>apple.verifyAndDecodeTransaction(jws),
 apply:async(scope:string,id:string,type:string,signed:string,proof:Record<string,unknown>,digest:string)=>{
  if(scope!==run)throw Error('scope_mismatch');
  const [r]=await sql`select solapath_sandbox_family_qual.apply_notice(${scope}::uuid,${id}::uuid,${type},${signed}::timestamptz,${JSON.stringify(proof)}::jsonb,${digest}) as result`;
  return r?.result;
 }
}));
