// Candidate deployment bundle. No deployment is implied by committing this file.
import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import { Environment } from 'npm:@apple/app-store-server-library@3.1.0';
import { SignedDataVerifier } from './apple-verifier.mjs';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { appleRootG3 } from './appleRoot.ts';
import { makeSandboxTestReceiver } from './receiver.ts';
import { X509Certificate } from './crypto-compat.ts';
import { instrumentVerifier } from './verifier-diagnostics.ts';
import { makeLifecycleForwarder } from './forward-lifecycle.ts';

const url=Deno.env.get('SUPABASE_URL');
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if(url!=='https://tmdozaxdvammarxsxjai.supabase.co'||!serviceKey) throw new Error('missing_sandbox_receiver_configuration');
const root=Buffer.from(appleRootG3,'base64');
if(createHash('sha256').update(root).digest('hex')!=='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179') throw new Error('invalid_trust_root');
const certificate=new X509Certificate(root);
if(!certificate.verify(certificate.publicKey)||!certificate.raw.equals(root)||!certificate.toString().startsWith('-----BEGIN CERTIFICATE-----'))throw new Error('certificate_runtime_unavailable');
console.info(JSON.stringify({event:'apple_certificate_runtime',adapter:'x509-compat-v1',rootSelfSignatureVerified:true,globalBufferAvailable:'Buffer' in globalThis,moduleBufferImported:true}));
const verifier=instrumentVerifier(new SignedDataVerifier([root],true,Environment.SANDBOX,'com.rfgforge.solapath',undefined),event=>console.info(JSON.stringify(event)));
const db=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(makeSandboxTestReceiver({
 now:Date.now,
 log:event=>console.info(JSON.stringify(event)),
 verify:async jws=>await verifier.verifyAndDecodeNotification(jws) as unknown as Record<string,unknown>,
 forwardLifecycle:makeLifecycleForwarder(async jws=>await verifier.verifyAndDecodeTransaction(jws) as unknown as Record<string,unknown>),
 record:async receipt=>{
  const {data,error}=await db.rpc('record_apple_sandbox_test_receipt',{p_id:receipt.notificationId,p_hash:receipt.payloadHash,p_signed:receipt.signedAt});
  if(error)return 'unknown';
  return data==='stored'||data==='already_stored'||data==='conflict'?data:'unknown';
 }
}));
