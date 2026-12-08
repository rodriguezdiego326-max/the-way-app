import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync,rmSync } from 'node:fs';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { build } from 'esbuild';
const dir=mkdtempSync(fileURLToPath(new URL('./.adapter-test-',import.meta.url)));
after(()=>rmSync(dir,{recursive:true,force:true}));
const outfile=join(dir,'adapter.mjs');
await build({entryPoints:[fileURLToPath(new URL('./apple-server-adapter.ts',import.meta.url))],outfile,bundle:true,packages:'external',format:'esm',platform:'node'});
const {createAppleServerAdapter:create}=await import(pathToFileURL(outfile).href);
const key=generateKeyPairSync('ec',{namedCurve:'prime256v1',privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey;
const config={environment:'Sandbox',appAppleId:1234567890,issuerId:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',keyId:'ABCDEFGHIJ',privateKey:key};
test('real SDK initializes separately for both Apple environments without exposing credentials or mutation methods',()=>{
 for(const environment of ['Sandbox','Production']){
  const a=create({...config,environment});assert.equal(a.environment,environment);
  assert.equal(Object.isFrozen(a),true);assert.equal(a.appAppleId,config.appAppleId);
  for(const prop of ['privateKey','issuerId','keyId','api','verifier','finishTransaction','setAppAccountToken'])assert.equal(a[prop],undefined);
 }
});
test('invalid configuration and unapproved environments fail closed',()=>{
 for(const patch of [{environment:'Xcode'},{environment:'LocalTesting'},{environment:'production'},{appAppleId:0},{appAppleId:1.5},{issuerId:'bad'},{keyId:'bad'},{privateKey:'bad'},{privateKey:''}]){
  assert.throws(()=>create({...config,...patch}),{message:'invalid_apple_server_configuration'});
 }
});
test('wrong cryptographic key type is rejected before client creation',()=>{
 const rsa=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}}).privateKey;
 assert.throws(()=>create({...config,privateKey:rsa}),/invalid_apple_server_configuration/);
});
test('malformed transaction IDs and signed envelopes are rejected before network access',async()=>{
 const a=create(config);
 for(const value of ['','abc','123/456','1'.repeat(31)])await assert.rejects(a.getAllSubscriptionStatuses(value),/invalid_transaction_id/);
 for(const verify of [a.verifyAndDecodeTransaction,a.verifyAndDecodeNotification,a.verifyAndDecodeRenewalInfo]){
  await assert.rejects(verify('bad'),/invalid_apple_signed_data/);
  await assert.rejects(verify('a'.repeat(65537)+'.b.c'),/invalid_apple_signed_data/);
 }
});
test('actual Apple verifier rejects forged signed transaction, notification and renewal data in both environments',async()=>{
 const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const forged=encode({alg:'ES256',x5c:[]})+'.'+encode({bundleId:'com.rfgforge.solapath',environment:'Sandbox'})+'.'+Buffer.alloc(64).toString('base64url');
 for(const environment of ['Sandbox','Production']){
  const a=create({...config,environment});
  await assert.rejects(a.verifyAndDecodeTransaction(forged),/apple_transaction_verification_failed/);
  await assert.rejects(a.verifyAndDecodeNotification(forged),/apple_notification_verification_failed/);
  await assert.rejects(a.verifyAndDecodeRenewalInfo(forged),/apple_renewal_verification_failed/);
 }
});
