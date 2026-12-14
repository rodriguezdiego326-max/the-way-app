import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,chmodSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {challenge,seal,responseName,prepareRunnerChallenge,loadRunnerChallenge} from './owner-envelope.mjs';
const args=['a'.repeat(40),332,'b'.repeat(64)];
const a=challenge(...args),b=challenge(...args),key=randomBytes(32);
const wrapped=seal(a.c,key);
test('only the intended runner can recover a fresh package key',()=>{
 assert.deepEqual(a.open(wrapped),key);assert.throws(()=>b.open(wrapped));
 assert.notEqual(responseName(a.c),responseName(b.c));
 assert.notEqual(wrapped,seal(a.c,key));
});
test('rejects changed package, commit, number, malformed and modified response',()=>{
 for(const change of [{ipa:'f'.repeat(64)},{commit:'e'.repeat(40)},{build:333}]){
  assert.throws(()=>a.open(seal({...a.c,...change},key)));
 }
 assert.throws(()=>a.open((wrapped[0]==='A'?'B':'A')+wrapped.slice(1)));
 assert.throws(()=>a.open(''));assert.throws(()=>seal(a.c,Buffer.alloc(4)));
});

test('completed-step challenge keeps its private key on the runner and consumes it once',()=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-envelope-'));
 try{
  const c=prepareRunnerChallenge(...args,dir),sealed=seal(c,key);
  assert.throws(()=>prepareRunnerChallenge(...args,dir));
  assert.throws(()=>loadRunnerChallenge('f'.repeat(40),args[1],args[2],dir));
  const loaded=loadRunnerChallenge(...args,dir);assert.deepEqual(loaded.c,c);
  assert.deepEqual(loaded.open(sealed),key);
  assert.equal(existsSync(join(dir,'.solapath-owner-private.pem')),false);
  assert.equal(existsSync(join(dir,'.solapath-owner-challenge.json')),false);
  assert.throws(()=>loadRunnerChallenge(...args,dir));
 }finally{rmSync(dir,{recursive:true,force:true})}
});
test('rejects public-readable runner key and mismatched challenge',()=>{
 const dir=mkdtempSync(join(tmpdir(),'owner-envelope-'));
 try{
  prepareRunnerChallenge(...args,dir);
  const secret=join(dir,'.solapath-owner-private.pem'),pub=join(dir,'.solapath-owner-challenge.json');
  chmodSync(secret,0o644);assert.throws(()=>loadRunnerChallenge(...args,dir));chmodSync(secret,0o600);
  const changed=JSON.parse(readFileSync(pub));changed.pub=b.c.pub;writeFileSync(pub,JSON.stringify(changed));
  assert.throws(()=>loadRunnerChallenge(...args,dir));
 }finally{rmSync(dir,{recursive:true,force:true})}
});
import {pack,unpack,authorize} from './owner-package.mjs';
import {createHash} from 'node:crypto';
const ipa=Buffer.from('synthetic internal package');
const receipt={bundleId:'com.rfgforge.solapath.staging',signedInternalOnly:true,releaseReady:false,
 buildNumber:332,sourceCommit:'c'.repeat(40),ipaSha256:createHash('sha256').update(ipa).digest('hex')};
test('only matching staging receipts, key, approved challenge and original bytes pass',()=>{
 const enc=pack(ipa,receipt,key);
 const worker=challenge(args[0],332,receipt.ipaSha256);
 const sealed=authorize(worker.c,args[0],receipt,enc,key);
 assert.deepEqual(unpack(enc,receipt,worker.open(sealed)),ipa);
 for(const fields of [{bundleId:'com.rfgforge.solapath'},{releaseReady:true},{signedInternalOnly:false},{ipaSha256:'0'.repeat(64)}])
  assert.throws(()=>pack(ipa,{...receipt,...fields},key));
 assert.throws(()=>authorize(worker.c,'f'.repeat(40),receipt,enc,key));
 assert.throws(()=>authorize(worker.c,args[0],receipt,enc,randomBytes(32)));
 enc[29]^=1;assert.throws(()=>authorize(worker.c,args[0],receipt,enc,key));
});
