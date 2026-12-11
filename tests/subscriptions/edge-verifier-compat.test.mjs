import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {generateKeyPairSync,createPublicKey,X509Certificate as NativeX509} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build,transform} from 'esbuild';
import {runInNewContext} from 'node:vm';
import jwt from 'jsonwebtoken';
import {SignedDataVerifier as NativeVerifier} from '@apple/app-store-server-library';
import {buildAppleEdgeVerifier} from '../../scripts/build-apple-edge-verifier.mjs';
const require=createRequire(import.meta.url),dir=mkdtempSync(join(tmpdir(),'solapath-cert-test-'));
after(()=>rmSync(dir,{recursive:true,force:true}));
const folder=fileURLToPath(new URL('./hosted-sandbox/',import.meta.url));
const outfile=join(dir,'verifier.mjs');
await build({stdin:{contents:`export {SignedDataVerifier} from ${JSON.stringify(join(folder,'apple-verifier.mjs'))}; export {X509Certificate} from ${JSON.stringify(join(folder,'crypto-compat.ts'))}; export {instrumentVerifier,classifyVerificationFailure} from ${JSON.stringify(join(folder,'verifier-diagnostics.ts'))}; export {normalizePublicKeyCurve} from ${JSON.stringify(join(folder,'jwt-compat.ts'))};`,resolveDir:folder},outfile,bundle:true,format:'esm',platform:'node',plugins:[{name:'pinned-npm-imports',setup(b){b.onResolve({filter:/^npm:/},({path})=>{const m=path.match(/^npm:(@[^/]+\/[^@/]+|[^@/]+)@[^/]+(\/.*)?$/);if(!m)throw Error('invalid pinned import');return {path:require.resolve(m[1]+(m[2]??'')),external:true};});}}]});
const {SignedDataVerifier:EdgeVerifier,X509Certificate:EdgeX509,instrumentVerifier,classifyVerificationFailure,normalizePublicKeyCurve}=await import(pathToFileURL(outfile));
const openssl=(...args)=>execFileSync('openssl',args,{stdio:'pipe'});
function cert(name,issuer,{ca=false,marker=true,days='2'}={}){
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey;
 const pem=key.export({type:'pkcs8',format:'pem'});
 const kp=join(dir,name+'.key'),cp=join(dir,name+'.pem'),csr=join(dir,name+'.csr'),ext=join(dir,name+'.cnf');
 writeFileSync(kp,pem,{mode:0o600});
 let extensions=`basicConstraints=critical,CA:${ca?'TRUE':'FALSE'}\nkeyUsage=critical,${ca?'keyCertSign,cRLSign':'digitalSignature'}\n`;
 if(marker&&issuer)extensions+=(ca?'1.2.840.113635.100.6.2.1':'1.2.840.113635.100.6.11.1')+'=DER:05:00\n';
 if(issuer)extensions+='authorityInfoAccess=OCSP;URI:http://ocsp.example.invalid/fixture\n';
 writeFileSync(ext,extensions);
 openssl('req','-new','-key',kp,'-subj','/CN='+name,'-out',csr);
 openssl('x509','-req','-in',csr,...(issuer?['-CA',issuer.cp,'-CAkey',issuer.kp]:['-signkey',kp]),'-set_serial',String(++cert.serial),'-days',days,'-extfile',ext,'-out',cp);
 return {key,kp,cp,raw:new NativeX509(readFileSync(cp)).raw};
}
cert.serial=10;
const root=cert('root',null,{ca:true});
const intermediate=cert('intermediate',root,{ca:true});
const leaf=cert('leaf',intermediate);
const missingMarker=cert('missing-marker',intermediate,{marker:false});
const bundle='com.rfgforge.solapath';
const envelope={version:'2.0',notificationType:'TEST',notificationUUID:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',signedDate:Date.now(),data:{bundleId:bundle,environment:'Sandbox'}};
const token=(patch={},signer=leaf)=>jwt.sign({...envelope,...patch},signer.key,{algorithm:'ES256',noTimestamp:true,header:{x5c:[signer.raw,intermediate.raw,root.raw].map(x=>x.toString('base64'))}});
const make=(Type,roots=[root.raw])=>{const v=new Type(roots,true,'Sandbox',bundle);v.ocspCalls=0;v.checkOCSPStatus=async()=>{v.ocspCalls++;};return v;};

test('vendored verifier exactly reproduces the pinned SDK with module imports converted',()=>{
 assert.equal(readFileSync(join(folder,'apple-verifier.mjs'),'utf8'),buildAppleEdgeVerifier());
 const entry=readFileSync(join(folder,'index.ts'),'utf8');
 assert.match(entry,/SignedDataVerifier\(\[root\],true,Environment\.SANDBOX/);
 assert.match(entry,/from '\.\/apple-verifier\.mjs'/);
});
test('certificate adapter agrees with native Node for raw DER, PEM, AIA and signatures',()=>{
 const appleRoot=Buffer.from(readFileSync(join(folder,'appleRoot.ts'),'utf8').match(/"([A-Za-z0-9+/=]+)"/)[1],'base64');
 const apple=new EdgeX509(appleRoot);assert.equal(apple.verify(apple.publicKey),true);assert.equal(apple.toString(),new NativeX509(appleRoot).toString());
 for(const [subject,issuer] of [[root,root],[intermediate,root],[leaf,intermediate]]){
  const native=new NativeX509(subject.raw),edge=new EdgeX509(subject.raw),key=new NativeX509(issuer.raw).publicKey;
  assert.deepEqual(edge.raw,native.raw);assert.equal(edge.toString(),native.toString());
  assert.equal(edge.infoAccess,native.infoAccess);assert.equal(edge.verify(key),native.verify(key));assert.equal(edge.verify(key),true);
  const wrong=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey;
  assert.equal(edge.verify(wrong),false);assert.equal(native.verify(wrong),false);
  const changed=Buffer.from(subject.raw);changed[changed.length-1]^=1;
  assert.equal(new EdgeX509(changed).verify(key),false);assert.equal(new NativeX509(changed).verify(key),false);
 }
 assert.throws(()=>new EdgeX509(Buffer.from('not a certificate')));
 const edge=new EdgeX509(root.raw),raw=edge.raw;raw[0]^=1;assert.deepEqual(edge.raw,root.raw);
});
test('full Apple verification succeeds for a valid test chain and invokes both OCSP checks',async()=>{
 for(const Type of [NativeVerifier,EdgeVerifier]){
  const verifier=make(Type);assert.deepEqual(await verifier.verifyAndDecodeNotification(token()),envelope);
  assert.equal(verifier.ocspCalls,2);
 }
});
test('the corrected verifier authenticates a signed sandbox transaction and rejects wrong identity',async()=>{
 const now=Date.now();
 const sample={environment:'Sandbox',bundleId:bundle,appAccountToken:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',productId:'com.rfgforge.solapath.plus.monthly',type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'200000123456',originalTransactionId:'200000123450',expiresDate:now+3600000,signedDate:now,purchaseDate:now-1000};
 const signed=(patch={})=>jwt.sign({...sample,...patch},leaf.key,{algorithm:'ES256',noTimestamp:true,header:{x5c:[leaf.raw,intermediate.raw,root.raw].map(x=>x.toString('base64'))}});
 for(const Type of [NativeVerifier,EdgeVerifier]){
  const verifier=make(Type);
  assert.deepEqual(await verifier.verifyAndDecodeTransaction(signed()),sample);
  assert.equal(verifier.ocspCalls,2);
  for(const patch of [{environment:'Production'},{bundleId:'other.app'}])await assert.rejects(make(Type).verifyAndDecodeTransaction(signed(patch)));
  const parts=signed().split('.'),signature=Buffer.from(parts[2],'base64url');signature[0]^=1;
  await assert.rejects(make(Type).verifyAndDecodeTransaction(parts[0]+'.'+parts[1]+'.'+signature.toString('base64url')));
 }
});
test('verifier works in an Edge module scope without a global Buffer',async()=>{
 const {code}=await transform(readFileSync(outfile,'utf8'),{format:'cjs',platform:'node',sourcefile:'verifier.mjs'});
 const module={exports:{}};
 runInNewContext(code,{module,exports:module.exports,require});
 const verifier=make(module.exports.SignedDataVerifier);
 assert.deepEqual(await verifier.verifyAndDecodeNotification(token()),envelope);
 assert.equal(verifier.ocspCalls,2);
});
test('legacy Deno curve aliases are normalized only when the SPKI curve agrees',()=>{
 for(const [alias,name,algorithm] of [['p256','prime256v1','ES256'],['p384','secp384r1','ES384'],['p521','secp521r1','ES512']]){
  const {privateKey}=generateKeyPairSync('ec',{namedCurve:name}),key=createPublicKey(privateKey);
  Object.defineProperty(key,'asymmetricKeyDetails',{configurable:true,value:{namedCurve:alias}});
  const signed=jwt.sign({fixture:true},privateKey,{algorithm,noTimestamp:true});
  assert.throws(()=>jwt.verify(signed,key),/requires curve/);
  assert.equal(normalizePublicKeyCurve(key),key);
  assert.equal(key.asymmetricKeyDetails.namedCurve,name);
  assert.deepEqual(jwt.verify(signed,key),{fixture:true});
 }
 const wrong=createPublicKey(generateKeyPairSync('ec',{namedCurve:'secp384r1'}).privateKey);
 Object.defineProperty(wrong,'asymmetricKeyDetails',{configurable:true,value:{namedCurve:'p256'}});
 assert.throws(()=>normalizePublicKeyCurve(wrong),/public_key_curve_mismatch/);
 const unknown=createPublicKey(leaf.key);
 Object.defineProperty(unknown,'asymmetricKeyDetails',{value:{namedCurve:'unknown'}});
 assert.equal(normalizePublicKeyCurve(unknown),unknown);
 assert.throws(()=>jwt.verify(token(),unknown),/requires curve/);
});
test('stage diagnostics preserve real verification and identify a failed marker check',async()=>{
 const events=[],verifier=instrumentVerifier(make(EdgeVerifier),event=>events.push(event));
 assert.deepEqual(await verifier.verifyAndDecodeNotification(token()),envelope);
 assert.equal(events.length,0);
 await assert.rejects(verifier.verifyAndDecodeNotification(token({},missingMarker)));
 const chain=events.find(e=>e.stage==='verifyCertificateChainWithoutCaching');
 assert.equal(chain.chainChecks.leafMarker,false);
 assert.equal(chain.chainChecks.rootSignature,true);
 assert.equal(chain.chainChecks.leafSignature,true);
 assert.equal(chain.chainChecks.intermediateCa,true);
 assert.equal(JSON.stringify(events).includes(token({},missingMarker)),false);
});
test('failure classification cannot emit raw errors, causes, codes, names or stacks',()=>{
 const secret='SENSITIVE_PAYLOAD_CREDENTIAL';
 const failure={name:secret,code:secret,message:secret,stack:secret,cause:{name:'ReferenceError',message:'Buffer is not defined '+secret,stack:'verifyJWT '+secret,code:'ERR_NOT_IMPLEMENTED'}};
 const safe=classifyVerificationFailure(failure);
 assert.equal(safe.runtimeIssue,'buffer_missing');assert.equal(safe.runtimeCode,'ERR_NOT_IMPLEMENTED');
 assert.equal(JSON.stringify(safe).includes(secret),false);
 assert.doesNotThrow(()=>classifyVerificationFailure({get cause(){throw Error(secret);}}));
});
test('throwing stage logger preserves original synchronous and asynchronous failures',async()=>{
 const failure=Error('original failure');
 const verifier=instrumentVerifier({verifyJWT:async()=>{throw failure;},verifyCertificateChainWithoutCaching:async()=>42,checkOCSPStatus:async()=>17,checkDates:()=>{throw failure;}},()=>{throw Error('logging failure');});
 await assert.rejects(verifier.verifyJWT(),error=>error===failure);
 assert.throws(()=>verifier.checkDates(),error=>error===failure);
 assert.equal(await verifier.verifyCertificateChainWithoutCaching(),42);
 assert.equal(await verifier.checkOCSPStatus(),17);
});
test('chain trust, markers, dates, app identity, environment and JWS integrity fail closed',async()=>{
 const valid=token(),parts=valid.split('.'),signature=Buffer.from(parts[2],'base64url');signature[0]^=1;
 const tampered=parts[0]+'.'+parts[1]+'.'+signature.toString('base64url');
 for(const Type of [NativeVerifier,EdgeVerifier]){
  for(const value of [tampered,token({data:{...envelope.data,bundleId:'other.app'}}),token({data:{...envelope.data,environment:'Production'}}),token({},missingMarker)]){
   await assert.rejects(make(Type).verifyAndDecodeNotification(value));
  }
  await assert.rejects(make(Type,[leaf.raw]).verifyAndDecodeNotification(valid));
  const Cert=Type===NativeVerifier?NativeX509:EdgeX509;
  for(const offset of [-86400000,3*86400000])await assert.rejects(make(Type).verifyCertificateChainWithoutCaching([new Cert(root.raw)],new Cert(leaf.raw),new Cert(intermediate.raw),new Date(Date.now()+offset)),error=>error.status===6);
  const v=make(Type);v.checkOCSPStatus=async()=>{throw Error('fixture OCSP failure');};
  await assert.rejects(v.verifyAndDecodeNotification(valid));
 }
});
test('adapter works when native X509 methods reproduce the hosted runtime failure',async()=>{
 const names=['raw','toString','verify','infoAccess'];
 const descriptors=Object.fromEntries(names.map(n=>[n,Object.getOwnPropertyDescriptor(NativeX509.prototype,n)]));
 const missing=()=>{throw Object.assign(Error('fixture native X509 method missing'),{code:'ERR_NOT_IMPLEMENTED'});};
 try{
  for(const name of names)Object.defineProperty(NativeX509.prototype,name,{configurable:true,...(['raw','infoAccess'].includes(name)?{get:missing}:{value:missing})});
  await assert.rejects(make(NativeVerifier).verifyAndDecodeNotification(token()),error=>error.status===1&&error.cause.code==='ERR_NOT_IMPLEMENTED');
  assert.deepEqual(await make(EdgeVerifier).verifyAndDecodeNotification(token()),envelope);
 }finally{for(const name of names)Object.defineProperty(NativeX509.prototype,name,descriptors[name]);}
});
