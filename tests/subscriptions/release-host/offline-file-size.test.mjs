// Node 24 --experimental-transform-types. In-memory bridge only.
import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
const mocks=new Map([
 ['@capacitor/core','export const Capacitor={isNativePlatform:()=>true}'],
 ['@capacitor/filesystem','export const Directory={Cache:"cache"},Encoding={UTF8:"utf8"},Filesystem=globalThis.offlineCache'],
 ['@capacitor/share','export const Share=globalThis.offlineCache']
]);
registerHooks({resolve(id,ctx,next){
 if(mocks.has(id))return {url:'data:text/javascript,'+encodeURIComponent(mocks.get(id)),shortCircuit:true};
 if(!/^(node:|file:|\.\.)/.test(id))throw Error('offline only');
 return next(id,ctx);
}});
globalThis.fetch=()=>assert.fail('network unavailable');
let f;
globalThis.offlineCache={
 readdir:async()=>({files:[]}),
 writeFile:async({path,data})=>{
  f.writes++;f.text=data;f.path=path;
  return {uri:f.noUri?'':'file:///fixture/'+path};
 },
 readFile:async()=>{f.readBytes=Buffer.byteLength(f.text);return {data:f.text}},
 stat:async()=>f.report(Buffer.byteLength(f.text,'utf8')),
 share:async({files})=>{f.shares.push(files);return {}},
 deleteFile:async({path})=>{f.cleanups.push(path)}
};
const {deliverDataExport}=await import('../../../src/lib/dataExportFile.ts');
const good=size=>({size,type:'file',uri:'file:///fixture/'+f.path});
const payload={note:'Oración 🙏 — ἐλπίς',body:'中文',line:'a\nb'};
beforeEach(()=>{f={writes:0,shares:[],cleanups:[],report:good}});
for(const [why,report] of [
 ['truncated',n=>good(n-1)],['trailing data',n=>good(n+1)],
 ['missing size',()=>({type:'file'})],['directory',size=>({type:'directory',size})],
 ['code units instead of bytes',()=>good(f.text.length)],['missing location',good]
]){
 test('export / '+why+' prevents sharing and retry preserves text',async()=>{
  f.report=report;f.noUri=why==='missing location';
  const phases=[];
  await assert.rejects(deliverDataExport(payload,p=>phases.push(p)),e=>e.code==='export_file_unavailable'&&!e.message.includes('Oración'));
  assert.deepEqual(phases,['file']);
  assert.equal(f.shares.length,0);
  assert.deepEqual(f.cleanups,[f.path]);
  f.noUri=false;f.report=good;
  assert.equal(await deliverDataExport(payload,()=>{}),'completed');
  assert.deepEqual(JSON.parse(f.text),payload);
  assert.equal(f.shares.length,1);
  assert.equal(f.cleanups.length,2);
 });
}
const cap=25*1024*1024;
test('export / exact compact limit uses intact JSON without oversized indentation',async()=>{
 const record={text:'x'.repeat(cap-Buffer.byteLength(JSON.stringify({text:''})))};
 await deliverDataExport(record,()=>{});
 assert.equal(Buffer.byteLength(f.text),cap);
 assert.equal(JSON.parse(f.text).text.length,record.text.length);
 assert.equal(f.shares.length,1);
});
test('export / compact file one byte over the limit fails before writing',async()=>{
 const record={text:'x'.repeat(cap+1-Buffer.byteLength(JSON.stringify({text:''})))};
 await assert.rejects(deliverDataExport(record,()=>{}),e=>e.code==='export_file_unavailable');
 assert.equal(f.writes,0);assert.equal(f.shares.length,0);
});

import {setImmediate as tick} from 'node:timers/promises';
const cache=globalThis.offlineCache;
const location=()=> 'file:///fixture/'+f.path;
const failed=e=>e.code==='export_file_unavailable'&&!e.message.includes('Oración');
for(const mode of ['same bytes','different JSON','stale name','different folder','unexpected scheme',
 'query','missing stat location','read failed','non-text','account changed','cancel during read']){
 test('crossing / export '+mode+' then fresh download',async t=>{
  const original=cache.writeFile;
  const stop=new AbortController();
  let changed=false;
  const calls=[];
  t.mock.method(cache,'writeFile',async o=>{
   await original(o);
   return {uri:mode==='stale name'?location()+'.bak':mode==='unexpected scheme'?'https://offline.invalid/'+o.path:
    mode==='query'?location()+'?other':location()};
  });
  f.report=size=>({...good(size),uri:mode==='missing stat location'?undefined:
    mode==='different folder'?'file:///other/'+f.path:location()});
  t.mock.method(cache,'readFile',async o=>{
   calls.push(o);
   if(mode==='read failed')throw Error(payload.note);
   if(mode==='cancel during read')stop.abort();
   if(mode==='account changed')changed=true;
   if(mode==='non-text')return {data:new Blob([f.text])};
   const data=mode==='same bytes'?f.text.replace('中文','日本'):
    mode==='different JSON'?f.text.replace('note','memo'):f.text;
   assert.equal(Buffer.byteLength(data),Buffer.byteLength(f.text));
   return {data};
  });
  const phases=[];
  await assert.rejects(deliverDataExport(payload,p=>phases.push(p),stop.signal,async()=>{
   if(changed)throw Error('login changed');
  }),e=>mode==='account changed'?e.message==='login changed':failed(e));
  assert.deepEqual(phases,['file']);
  assert.deepEqual(f.cleanups,[f.path]);assert.deepEqual(f.shares,[]);
  if(['stale name','different folder','unexpected scheme','query','missing stat location'].includes(mode))
   assert.deepEqual(calls,[]);
  else assert.deepEqual(calls,[{path:f.path,directory:'cache',encoding:'utf8'}]);
  const old=f.path;
  t.mock.restoreAll();f.report=good;
  assert.equal(await deliverDataExport(payload,()=>{}),'completed');
  assert.notEqual(f.path,old);
  assert.deepEqual(f.shares,[[location()]]);
  assert.deepEqual(f.cleanups,[old,f.path]);
 });
}
for(const stage of ['stat','readFile'])for(const cause of ['abort','timeout','delayed timer']){
 test('crossing / '+stage+' '+cause+' while verifying file',async t=>{
  const c=new AbortController(),late=Promise.withResolvers();
  t.mock.timers.enable({apis:['setTimeout']});
  const start=Date.now();
  let now=start,returned=false,entered=false;
  t.mock.method(Date,'now',()=>now);
  const original=cache[stage];
  t.mock.method(cache,stage,async o=>{
   entered=true;
   const result=await original(o);
   if(cause==='delayed timer')now+=15001;
   else await late.promise;
   return result;
  });
  const work=deliverDataExport(payload,()=>{},c.signal).then(()=>false,e=>{returned=failed(e);return returned});
  await tick();
  if(cause==='abort')c.abort();
  if(cause==='timeout')t.mock.timers.tick(15001);
  await tick();
  const stopped=returned&&f.cleanups.length===1;
  late.resolve();
  await work;await tick();
  assert.ok(entered&&stopped);
  assert.deepEqual(f.shares,[]);
  assert.deepEqual(f.cleanups,[f.path]);
 });
}
test('crossing / compact JSON readback across 25 MiB with multibyte text',async()=>{
 const record={text:'🙏'.repeat(Math.floor((cap-Buffer.byteLength('{"text":""}'))/4))};
 const bytes=Buffer.byteLength(JSON.stringify(record));
 assert.equal(await deliverDataExport(record,()=>{}),'completed');
 assert.equal(f.readBytes,bytes);
 assert.equal(f.text,JSON.stringify(record));
 assert.deepEqual(f.shares,[[location()]]);
});

test('crossing / equivalent local file URLs with an escaped folder',async t=>{
 const original=cache.writeFile;
 t.mock.method(cache,'writeFile',async o=>{await original(o);return {uri:'file:/private/Cache%20Test/'+o.path}});
 f.report=size=>({...good(size),uri:'file:///private/Cache%20Test/'+f.path});
 assert.equal(await deliverDataExport(payload,()=>{}),'completed');
 assert.deepEqual(f.shares,[['file:///private/Cache%20Test/'+f.path]]);
});
for(const prefix of ['file://host/','file:////share/','file:///folder#','file:///tab\t/']){
 test('crossing / refuse ambiguous location '+JSON.stringify(prefix),async t=>{
  const original=cache.writeFile;
  t.mock.method(cache,'writeFile',async o=>{await original(o);return {uri:prefix+o.path}});
  f.report=size=>({...good(size),uri:prefix+f.path});
  await assert.rejects(deliverDataExport(payload,()=>{}),failed);
  assert.deepEqual(f.shares,[]);assert.deepEqual(f.cleanups,[f.path]);
 });
}
test('crossing / cleanup warning takes priority when content and removal both fail',async t=>{
 t.mock.method(cache,'readFile',async()=>({data:f.text.replace('中文','日本')}));
 t.mock.method(cache,'deleteFile',async()=>{throw Error(payload.note)});
 await assert.rejects(deliverDataExport(payload,()=>{}),e=>e.code==='export_cache_cleanup_failed'&&!e.message.includes(payload.note));
 assert.deepEqual(f.shares,[]);
});

for(const mode of ['timeout','delayed timer']){
 test('recovery13 / stale cleanup enumeration '+mode,async t=>{
  const late=Promise.withResolvers(),began=Promise.withResolvers();
  const older='solapath-data-export-2026-12-18.json';
  let calls=0,now=1000,reason;
  t.mock.timers.enable({apis:['setTimeout']});
  t.mock.method(Date,'now',()=>now);
  t.mock.method(cache,'readdir',async()=>{
   calls++;
   if(calls===1){
    began.resolve();
    if(mode==='delayed timer'){now+=15001;return {files:[{type:'file',name:older}]}}
    return late.promise;
   }
   return {files:[]};
  });
  const first=deliverDataExport(payload,()=>{}).catch(e=>{reason=e.code;return 'failed'});
  await began.promise;
  // Queue another delivery behind the first cleanup. It must never reuse the
  // first attempt's result and may proceed only after that listing is retired.
  const second=deliverDataExport({note:'fresh fixture'},()=>{});
  await tick();
  if(mode==='timeout')t.mock.timers.tick(15001);
  await tick();
  const stopped=reason==='export_cache_cleanup_failed'&&calls===2;
  late.resolve({files:[{type:'file',name:older}]});
  await first;await second;
  assert.ok(stopped);
  assert.equal(f.writes,1);
  assert.equal(f.shares.length,1);
  assert.deepEqual(f.cleanups,[f.path]);
  assert.deepEqual(JSON.parse(f.text),{note:'fresh fixture'});
 });
}
