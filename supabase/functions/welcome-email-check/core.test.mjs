import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkConnection} from './core.mjs';
test('missing secret never connects',async()=>assert.equal((await checkConnection('',()=>{throw Error('must not connect')})).status,'missing_or_invalid_secret'));
test('malformed secret never connects',async()=>assert.equal((await checkConnection('bad',()=>{throw Error('must not connect')})).sent,0));
test('verify succeeds without sending and closes',async()=>{let closed=0;let config;const r=await checkConnection('abcd efgh ijkl mnop',o=>{config=o;return{verify:async()=>true,close:()=>closed++}});assert.equal(r.status,'gmail_connection_verified');assert.equal(r.sent,0);assert.equal(closed,1);assert.equal(config.port,465);assert.equal(config.secure,true);assert.equal(config.auth.user,'solapath.team@gmail.com');assert.equal(config.auth.pass,'abcdefghijklmnop');assert.equal(config.logger,false);});
test('auth errors sanitized',async()=>{const r=await checkConnection('abcdefghijklmnop',()=>({verify:async()=>{throw{code:'EAUTH',message:'private detail'}},close(){}}));assert.deepEqual(r,{ok:false,status:'gmail_authentication_failed',sent:0});});
test('network errors sanitized',async()=>{const r=await checkConnection('abcdefghijklmnop',()=>({verify:async()=>{throw Error('secret')},close(){}}));assert.equal(r.status,'gmail_connection_failed');assert.ok(!JSON.stringify(r).includes('secret'));});
test('factory failure sanitized',async()=>assert.equal((await checkConnection('abcdefghijklmnop',()=>{throw Error('private')})).status,'gmail_connection_failed'));
