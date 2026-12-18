// Production recording store and original export flow. A new module instance
// reopens the same simulated IndexedDB. Native file/share calls use a temp tree.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';

const code=await build({
 stdin:{contents:"export * from './src/lib/sermonRecordingStore';export * from './src/lib/originalAudioExport'",resolveDir:process.cwd()},
 write:false,bundle:true,format:'esm',platform:'node',
 alias:{'@/lib/sermonRecordingStore':'./src/lib/sermonRecordingStore.ts'},
 plugins:[{name:'recording-bridge',setup(b){
  const mocks={
   '@/lib/supabase':'export const supabase={auth:f.auth}',
   '@capacitor/share':'export const Share={share:f.share}',
   '@/lib/sermonRecorderNative':'export const isSermonRecorderAvailable=()=>true,sermonRecorderNative=f.native',
  };
  b.onResolve({filter:/^@/},a=>mocks[a.path]?{path:a.path,namespace:'bridge'}:undefined);
  b.onLoad({filter:/.*/,namespace:'bridge'},a=>({contents:'const f=globalThis.__recording;'+mocks[a.path]}));
 }}]
});
const reopen=()=>import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());
const hash=data=>createHash('sha256').update(data).digest('hex');

async function fixture(t){
 globalThis.indexedDB=new IDBFactory();
 const a=crypto.randomUUID(),b=crypto.randomUUID(),id=crypto.randomUUID();
 const root=mkdtempSync(join(tmpdir(),'solapath-recording-')),out=join(root,'SermonAudioExports');
 const original=join(root,id+'.m4a'),material=Buffer.alloc(16385,29),expected=hash(material);
 mkdirSync(out);writeFileSync(original,material);
 const f=globalThis.__recording={a,b,id,owner:a,expected,out,original,shares:[],prepared:0};
 t.after(()=>{
  try{assert.equal(hash(readFileSync(original)),expected);assert.equal(f.change,undefined)}
  finally{delete globalThis.__recording;rmSync(root,{recursive:true,force:true})}
 });
 const temp=token=>join(out,'solapath-audio-'+token+'.m4a');
 f.auth={
  getUser:async()=>({data:{user:{id:f.owner}}}),
  onAuthStateChange:cb=>{f.change=cb;return {data:{subscription:{unsubscribe:()=>{delete f.change}}}}},
 };
 f.native={
  prepareOriginalAudioExport:async({fileName,token})=>{
   f.prepared++;assert.equal(fileName,id+'.m4a');
   copyFileSync(original,temp(token));
   if(f.switch){f.owner=b;f.change('SIGNED_IN',{user:{id:b}})}
   if(f.interrupt)await f.interrupt();
   return {uri:pathToFileURL(temp(token)).href,sizeBytes:material.length};
  },
  cleanupOriginalAudioExport:async({token})=>{
   if(f.locked)throw Error('locked');
   rmSync(temp(token),{force:true});
  },
  cleanupAbandonedOriginalAudioExports:async()=>{
   for(const file of readdirSync(out))rmSync(join(out,file));
  }
 };
 f.share=async({files})=>{
  assert.equal(files.length,1);f.shares.push(hash(readFileSync(fileURLToPath(files[0]))));
  if(f.cancel)throw Error('Share cancelled');
 };
 const first=await reopen();
 f.intent=await first.beginSermonCapture(a,id);
 return f;
}

test('interrupted recording reopens for its owner and completes only once',async t=>{
 const f=await fixture(t),s=await reopen();
 assert.deepEqual(await s.listSermonCaptureIntents(f.b),[]);
 assert.deepEqual(await s.listSermonCaptureIntents(f.a),[f.intent]);
 await assert.rejects(s.finishSermonCapture({...f.intent,profileId:f.b},1200));
 await assert.rejects(s.shareOriginalAudio(f.a,f.id));
 assert.equal(f.prepared,0);
 const first=await s.finishSermonCapture(f.intent,1200);
 const next=await reopen();
 assert.deepEqual(await next.finishSermonCapture(f.intent,1200),first);
 assert.equal((await next.listSermonRecordings(f.a)).length,1);
 assert.deepEqual(await next.listSermonCaptureIntents(f.a),[]);
});

for(const mode of ['completed','cancelled','locked','other login','switch','deleted during preparation','duplicate filename']){
 test('original and transcript survive reopen and controlled export / '+mode,async t=>{
  const f=await fixture(t),s=await reopen();
  const meta=await s.finishSermonCapture(f.intent,1200);
  const transcript={recordingId:f.id,text:'Synthetic text / Texto de prueba',createdAt:new Date().toISOString()};
  await s.saveSermonTranscript(transcript);
  const next=await reopen();
  assert.deepEqual((await next.readOwnedSermonSnapshot(f.a)).recordings,[{meta,transcript,insights:null}]);
  assert.deepEqual((await next.readOwnedSermonSnapshot(f.b)).recordings,[]);
  f.cancel=mode==='cancelled';f.locked=mode==='locked';f.switch=mode==='switch';
  if(mode==='other login')f.owner=f.b;
  if(mode==='duplicate filename'){
   await next.saveSermonRecording({profileId:f.b,fileName:f.id.toUpperCase()+'.m4a',durationMs:1200,startedAt:meta.startedAt});
  }
  if(mode==='deleted during preparation')f.interrupt=()=>next.beginSermonDeletion(f.a,f.id,'recording');
  const action=next.shareOriginalAudio(f.a,f.id);
  if(mode==='completed'||mode==='cancelled')assert.equal(await action,mode);
  else await assert.rejects(action,{code:f.locked?'cleanup_failed':'unavailable'});
  if(f.locked){
   assert.equal(readdirSync(f.out).length,1);f.locked=false;
   await (await reopen()).cleanupOriginalAudioExports();
  }
  if(mode==='other login'||mode==='duplicate filename')assert.equal(f.prepared,0);
  assert.deepEqual(f.shares,['completed','cancelled','locked'].includes(mode)?[f.expected]:[]);
  assert.deepEqual(readdirSync(f.out),[]);
  const reopened=await reopen();
  if(f.interrupt){
   await assert.rejects(reopened.readOwnedSermonSnapshot(f.a));
   await assert.rejects(reopened.shareOriginalAudio(f.a,f.id));
  }else assert.deepEqual(await reopened.getSermonTranscript(f.id),transcript);
 });
}
