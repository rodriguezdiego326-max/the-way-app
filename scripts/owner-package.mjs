// Prepare an encrypted package for an approved owner delivery. No Apple credentials.
import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFileSync,writeFileSync,realpathSync,unlinkSync} from 'node:fs';
import {resolve,relative,dirname,sep} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {seal} from './owner-envelope.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const check=ok=>{if(!ok) throw Error('invalid_owner_package')};
function label(r){
 check(r.bundleId==='com.rfgforge.solapath.staging'&&r.signedInternalOnly===true&&r.releaseReady===false&&
  Number.isSafeInteger(r.buildNumber)&&r.buildNumber>0&&/^[a-f0-9]{40}$/.test(r.sourceCommit)&&/^[a-f0-9]{64}$/.test(r.ipaSha256));
 return Buffer.from('SOLAPATH Staging Build '+r.buildNumber+'; source '+r.sourceCommit);
}
export function pack(ipa,receipt,key){
 const aad=label(receipt);
 check(ipa.length>0&&hash(ipa)===receipt.ipaSha256&&key.length===32);
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(aad);
 const ciphertext=Buffer.concat([cipher.update(ipa),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]);
}
export function unpack(envelope,receipt,key){
 const decipher=createDecipheriv('aes-256-gcm',key,envelope.subarray(0,12));
 decipher.setAAD(label(receipt));decipher.setAuthTag(envelope.subarray(12,28));
 const ipa=Buffer.concat([decipher.update(envelope.subarray(28)),decipher.final()]);
 check(hash(ipa)===receipt.ipaSha256);return ipa;
}
export function authorize(c,commit,receipt,envelope,key){
 check(c.commit===commit&&c.build===receipt.buildNumber&&c.ipa===receipt.ipaSha256);
 unpack(envelope,receipt,key);
 return seal(c,key);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [ipaFile,receiptFile,keyFile]=process.argv.slice(2);
 const raw=readFileSync(receiptFile),receipt=JSON.parse(raw),ipa=readFileSync(ipaFile);
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
 check(relative(root,realpathSync(dirname(keyFile))).startsWith('..'+sep)||realpathSync(dirname(keyFile))===dirname(root));
 const key=randomBytes(32);
 try{
  const bytes=pack(ipa,receipt,key);
  check(unpack(bytes,receipt,key).equals(ipa));
  const file='Build'+receipt.buildNumber+'.ipa.enc';
  writeFileSync(keyFile,key.toString('base64'),{mode:0o600,flag:'wx'});
  try{writeFileSync(file,bytes,{flag:'wx'})}catch(error){unlinkSync(keyFile);throw error}
  console.log(JSON.stringify({file,build:receipt.buildNumber,source:receipt.sourceCommit,ipa:hash(ipa),size:ipa.length,
   keyHash:hash(key),cipherHash:hash(bytes),receiptHash:hash(raw)}));
 }finally{key.fill(0)}
}
