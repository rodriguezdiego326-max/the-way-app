// The public challenge may appear in CI logs. No unwrapped key crosses Git.
import {generateKeyPairSync, publicEncrypt, privateDecrypt, createPublicKey, constants, createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const check=(ok)=>{if(!ok) throw Error('invalid_delivery_challenge')};
function context(c){
 check(/^[a-f0-9]{40}$/.test(c.commit)&&/^[a-f0-9]{64}$/.test(c.ipa)&&Number.isSafeInteger(c.build)&&c.build>0);
 return Buffer.from(['solapath-owner-v1',c.commit,c.build,c.ipa,c.pub].join(':'));
}
const options=(c,key)=>({key,oaepHash:'sha256',oaepLabel:context(c),padding:constants.RSA_PKCS1_OAEP_PADDING});
export function challenge(commit,build,ipa){
 const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 const pub=publicKey.export({format:'der',type:'spki'}).toString('base64url');
 const c={commit,build,ipa,pub};
 context(c);
 return {c,open:sealed=>{
  check(/^[A-Za-z0-9_-]{512}$/.test(sealed));
  const key=privateDecrypt(options(c,privateKey),Buffer.from(sealed,'base64url'));
  check(key.length===32);return key;
 }};
}
export function seal(c,key){
 check(key.length===32&&/^[A-Za-z0-9_-]{563}$/.test(c.pub));
 const recipient=createPublicKey({key:Buffer.from(c.pub,'base64url'),type:'spki',format:'der'});
 check(recipient.asymmetricKeyType==='rsa'&&recipient.asymmetricKeyDetails.modulusLength===3072);
 return publicEncrypt(options(c,recipient),key).toString('base64url');
}
export const responseName=c=>'owner-response-'+createHash('sha256').update(context(c)).digest('hex').slice(0,24)+'.txt';
function git(...args){
 return execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:25000,maxBuffer:4096,
  env:{...process.env,GIT_TERMINAL_PROMPT:'0'}}).trim();
}
export async function receive(commit,build,ipa,branch){
 const {c,open}=challenge(commit,build,ipa);
 const ref='refs/heads/'+branch;
 check(/^codex\/staging-[0-9]+-transfer$/.test(branch));
 const current=()=>git('ls-remote','--exit-code','origin',ref).split(/\s/)[0];
 try{check(current()===commit)}catch{throw Error('transfer_branch_unavailable')}
 console.log('OWNER_PUBLIC_CHALLENGE '+JSON.stringify(c));
 const until=Date.now()+600000;
 while(Date.now()<until){
  await new Promise(r=>setTimeout(r,10000));
  let tip;
  try{tip=current()}catch{continue}
  if(tip===commit) continue;
  check(/^[a-f0-9]{40}$/.test(tip));
  git('fetch','--no-tags','--quiet','origin',ref);
  check(git('rev-parse','FETCH_HEAD')===tip&&git('rev-parse',tip+'^')===commit);
  const name=responseName(c);
  check(git('diff','--name-only',commit,tip)===name);
  // Never check out, source or execute files from the response.
  const key=open(git('show',tip+':'+name));
  console.log('OWNER_ENVELOPE_AUTHENTICATED');
  return key;
 }
 throw Error('owner_response_expired');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [file,keyPath,expectedCommit,expectedBuild,expectedHash]=process.argv.slice(2);
 const c=JSON.parse(readFileSync(file,'utf8'));
 check(c.commit===expectedCommit&&c.commit===git('rev-parse','HEAD')&&String(c.build)===expectedBuild&&c.ipa===expectedHash);
 const key=Buffer.from(readFileSync(keyPath,'utf8').trim(),'base64');
 try{writeFileSync(responseName(c),seal(c,key)+'\n',{flag:'wx'});}finally{key.fill(0)}
}
