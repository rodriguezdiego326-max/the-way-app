/**
 * Isolated server-only Apple SDK adapter. No HTTP listener, deployment,
 * payment activation or automatic environment fallback.
 * Configuration must come from protected server secrets, never a client.
 */
import { AppStoreServerAPIClient, Environment, SignedDataVerifier } from '@apple/app-store-server-library';
import { createPrivateKey, createHash, X509Certificate } from 'node:crypto';
import { appleRootG3 } from '../../supabase/functions/apple-subscription-sandbox/appleRoot';

type Config = {
 environment: 'Production'|'Sandbox';
 appAppleId: number;
 issuerId: string;
 keyId: string;
 privateKey: string;
};
const bundleId='com.rfgforge.solapath';
const invalid=():never=>{throw new Error('invalid_apple_server_configuration')};
const numericId=(v:unknown):v is string=>typeof v==='string'&&/^[0-9]{1,30}$/.test(v);
const signed=(v:unknown):v is string=>typeof v==='string'&&v.length<=65536&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(v);
export function createAppleServerAdapter(config:Config){
 if((config.environment!=='Production'&&config.environment!=='Sandbox')||
    !Number.isSafeInteger(config.appAppleId)||config.appAppleId<=0||
    typeof config.issuerId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(config.issuerId)||
    typeof config.keyId!=='string'||!(/^[A-Z0-9]{10}$/).test(config.keyId)||
    typeof config.privateKey!=='string'||config.privateKey.length>4096||
    !/^-----BEGIN PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END PRIVATE KEY-----\s*$/.test(config.privateKey))invalid();
 try{
  const key=createPrivateKey(config.privateKey);
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')invalid();
 }catch{invalid();}
 const root=Buffer.from(appleRootG3,'base64');
 if(createHash('sha256').update(root).digest('hex')!=='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179'||
    !new X509Certificate(root).ca)invalid();
 const environment=config.environment==='Production'?Environment.PRODUCTION:Environment.SANDBOX;
 // Do not expose either underlying SDK object, credentials or mutation APIs.
 const api=new AppStoreServerAPIClient(config.privateKey,config.keyId,config.issuerId,bundleId,environment);
 const verifier=new SignedDataVerifier([root],true,environment,bundleId,
   config.environment==='Production'?config.appAppleId:undefined);
 return Object.freeze({
  environment:config.environment,appAppleId:config.appAppleId,
  async getAllSubscriptionStatuses(original:string){
   if(!numericId(original))throw new Error('invalid_transaction_id');
   try{
    const result=await api.getAllSubscriptionStatuses(original);
    if(result.bundleId!==bundleId||result.environment!==environment||
       (config.environment==='Production'&&result.appAppleId!==config.appAppleId)||
       (result.appAppleId!=null&&result.appAppleId!==config.appAppleId)||
       !Array.isArray(result.data))throw new Error('unexpected_apple_response');
    return result;
   }catch{throw new Error('apple_status_unavailable');}
  },
  async verifyAndDecodeTransaction(jws:string):Promise<Record<string,unknown>>{
   if(!signed(jws))throw new Error('invalid_apple_signed_data');
   try{return await verifier.verifyAndDecodeTransaction(jws) as unknown as Record<string,unknown>;}
   catch{throw new Error('apple_transaction_verification_failed');}
  },
  async verifyAndDecodeNotification(jws:string):Promise<Record<string,unknown>>{
   if(!signed(jws))throw new Error('invalid_apple_signed_data');
   try{return await verifier.verifyAndDecodeNotification(jws) as unknown as Record<string,unknown>;}
   catch{throw new Error('apple_notification_verification_failed');}
  },
  async verifyAndDecodeRenewalInfo(jws:string):Promise<Record<string,unknown>>{
   if(!signed(jws))throw new Error('invalid_apple_signed_data');
   try{return await verifier.verifyAndDecodeRenewalInfo(jws) as unknown as Record<string,unknown>;}
   catch{throw new Error('apple_renewal_verification_failed');}
  },
 });
}
