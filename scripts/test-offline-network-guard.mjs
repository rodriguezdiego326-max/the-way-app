import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const guard=fileURLToPath(new URL('../tests/subscriptions/offline-network-guard.mjs',import.meta.url));
for(const [name,code] of [
 ['fetch',"await fetch('https://offline.invalid')"],
 ['TCP',"(await import('node:net')).connect({host:'203.0.113.1',port:9})"],
 ['TLS',"(await import('node:tls')).connect({host:'offline.invalid',port:443})"],
 ['DNS',"await (await import('node:dns/promises')).lookup('offline.invalid')"],
 ['UDP',"(await import('node:dgram')).createSocket('udp4')"],
]){
 test('offline preload rejects '+name+' before network I/O and fails closed',()=>{
  const result=spawnSync(process.execPath,['--import',guard,'--input-type=module','-e',
   "try{"+code+"}catch(e){if(e.message!=='offline_network_forbidden')throw e;}"],
   {encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH}});
  assert.equal(result.error,undefined);assert.equal(result.status,1);
  assert.equal(result.stdout,'');assert.equal(result.stderr,'offline_network_attempt_blocked\n');
 });
}
test('offline preload permits injected mock responses without claiming a network sandbox',()=>{
 const result=spawnSync(process.execPath,['--import',guard,'--input-type=module','-e',
  "const mock=async()=>new Response('mock-only');if(await (await mock()).text()!=='mock-only')throw Error('bad mock');"],
  {encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH}});
 assert.equal(result.status,0);assert.equal(result.stdout,'');assert.equal(result.stderr,'');
});
