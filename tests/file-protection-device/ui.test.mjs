// DOM sequencing tests with a synthetic native bridge. No native or physical
// qualification is inferred from these UI tests.
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const folder='tests/file-protection-device';
const html=readFileSync(folder+'/index.html','utf8');
assert.match(html,/connect-src 'none'/);
assert.match(html,/<script type="module" src="main.js">/);
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://protection.invalid',pretendToBeVisual:true});
const w=dom.window,$=id=>w.document.getElementById(id);
const r={status:'INCOMPLETE',stage:'relaunch',buildNumber:342,sourceCommit:'a'.repeat(40),deviceQualified:false,checks:{},lockArmed:false};
const calls=[];let hold=false,error=false,release;
w.__probeApi=new Proxy({},{get(_,method){return async()=>{
 calls.push(method);if(error)throw Error('synthetic bridge failure');
 if(hold)await new Promise(resolve=>release=resolve);
 return structuredClone(r);
};}});
const code=readFileSync(folder+'/main.mjs','utf8').replace("import {registerPlugin} from '@capacitor/core';","const registerPlugin=()=>globalThis.__probeApi;");
const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
const passed=[];
try{
 await w.eval('(async()=>{'+code+'})()');
 assert.equal($('title').textContent,'Close and reopen this app');
 assert.ok($('action').hidden&&$('restart').hidden);assert.ok(calls.every(x=>x==='status'));passed.push('no automatic lock/share/restart');
 r.stage='lock';w.dispatchEvent(new w.Event('pageshow'));await settle();
 assert.equal($('action').textContent,'Start lock check');
 hold=true;$('action').click();await settle();assert.ok($('action').disabled);
 $('action').click();w.dispatchEvent(new w.Event('pageshow'));await settle();
 assert.equal(calls.filter(x=>x==='armLock').length,1);passed.push('pending action blocks duplicate action and foreground polling');
 hold=false;r.lockArmed=true;release();await settle();
 assert.ok($('action').hidden);assert.match($('message').textContent,/Lock your iPhone now/);passed.push('armed state requires real lock');
 r.stage='share';r.lockArmed=false;w.document.dispatchEvent(new w.Event('visibilitychange'));await settle();
 assert.equal($('action').textContent,'Share generated sample');
 $('action').click();await settle();assert.equal($('status').textContent,'INCOMPLETE');assert.ok(!$('action').hidden);passed.push('cancelled handoff remains incomplete');
 Object.assign(r,{stage:'passed',status:'PASS',deviceQualified:true});w.dispatchEvent(new w.Event('pageshow'));await settle();
 assert.equal($('title').textContent,'Protection checks passed');assert.ok($('action').hidden);passed.push('completed native receipt rendered');
 error=true;w.dispatchEvent(new w.Event('pageshow'));await settle();
 assert.equal($('status').textContent,'INCOMPLETE');assert.equal($('count').textContent,'Physical-device result: pending');assert.ok($('action').hidden);passed.push('bridge failure clears stale pass');
 error=false;Object.assign(r,{stage:'deviceRequired',status:'DEVICE_REQUIRED',deviceQualified:false});w.dispatchEvent(new w.Event('pageshow'));await settle();
 assert.equal($('title').textContent,'Physical iPhone required');assert.match($('message').textContent,/not a device pass/);passed.push('simulator remains unqualified');
 assert.equal(calls.filter(x=>x==='share').length,1);assert.equal(calls.filter(x=>x==='restart').length,0);passed.push('only requested bridge actions executed');
 console.log(JSON.stringify({status:'PASS',scope:'DOM sequencing with synthetic native bridge',count:passed.length,passed,deviceQualified:false,realProviderCalls:0}));
}finally{w.close();}
