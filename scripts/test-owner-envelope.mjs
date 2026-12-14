import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {challenge,seal,responseName} from './owner-envelope.mjs';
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
