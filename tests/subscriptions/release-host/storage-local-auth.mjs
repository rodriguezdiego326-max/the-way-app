// One-use Supabase CLI stack. Synthetic byte arrays only. No media, keys,
// storage URLs or user identifiers are written to the test log.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {createClient} from '@supabase/supabase-js';
const origin='http://127.0.0.1:54321';
const {GITHUB_RUN_ID,API_URL,ANON_KEY,SERVICE_ROLE_KEY,RUNNER_ENVIRONMENT}=process.env;
assert.equal(API_URL,origin);
assert.equal(RUNNER_ENVIRONMENT,'github-hosted');assert.match(GITHUB_RUN_ID,/^\d+$/);
assert.ok(ANON_KEY&&SERVICE_ROLE_KEY);
const sql=input=>execFileSync('docker',['exec','-i','supabase_db_storagelocal'+GITHUB_RUN_ID,
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],
 {input,encoding:'utf8',timeout:20000}).trim();
assert.equal(sql('select count(*) from auth.users'),'0');
assert.equal(sql('select count(*) from storage.objects'),'0');
const name='sermon-transcription-temp';
const schema=readFileSync('supabase/migrations/20261108150149_build134_sermon_transcripts_and_temp_audio.sql','utf8');
assert.ok(!schema.includes('https://'));
sql('begin;'+schema+'\ncommit;');
assert.equal(sql("select not public from storage.buckets where id='"+name+"'"),'t');
const client=(key=ANON_KEY)=>createClient(origin,key,{
 auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},
 global:{fetch:(url,init)=>{assert.equal(new URL(url).origin,origin);return fetch(url,{...init,redirect:'error'})}}
});
const admin=client(SERVICE_ROLE_KEY);
const ok=(result,action)=>{if(result.error)throw Error(action+' failed, status '+(result.error.statusCode??result.error.status));return result.data};
async function account(){
 const credentials={email:randomUUID()+'@example.invalid',password:randomBytes(30).toString('hex')};
 const {user}=ok(await admin.auth.admin.createUser({...credentials,email_confirm:true}),'create');
 const c=client();
 ok(await c.auth.signInWithPassword(credentials),'sign in');
 return {id:user.id,c,store:c.storage.from(name)};
}
const a=await account(),b=await account(),job=randomUUID(),other=randomUUID();
const path=(owner,j=job,i=0)=>owner.id+'/'+j+'/part-'+i+'.m4a';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const upload=async(store,key,bytes)=>ok(await store.upload(key,bytes,{contentType:'audio/mp4',upsert:false}),'upload');
const download=async(store,key)=>Buffer.from(await ok(await store.download(key),'download').arrayBuffer());
const count=()=>Number(sql('select count(*) from storage.objects'));
const keep=randomBytes(8193),peer=randomBytes(512);
await upload(a.store,path(a,other),keep);
await upload(b.store,path(b),peer);
await upload(a.store,path(a),randomBytes(319));
await upload(a.store,path(a,job,1),randomBytes(478));
assert.equal(count(),4);
assert.ok((await b.store.download(path(a))).error);
assert.ok((await b.store.upload(path(a,job,2),peer,{contentType:'audio/mp4'})).error);
assert.ok((await client().storage.from(name).download(path(a))).error);
assert.deepEqual(ok(await b.store.list(a.id+'/'+job),'peer list'),[]);
await b.store.remove([path(a)]);
assert.equal(count(),4);
console.log('PASS four nonempty private test objects, anonymous and cross-account isolation including the same job ID');
const source=(await build({stdin:{resolveDir:process.cwd(),contents:`
 export * from './src/lib/transcriptionCleanupRetry';
 export {exportCleanupQueue} from './src/lib/transcriptionCleanupQueue';`},
 tsconfig:'tsconfig.app.json',write:false,bundle:true,format:'iife',globalName:'app',platform:'neutral',
 plugins:[{name:'loopback',setup(ctx){
  ctx.onResolve({filter:/^@\/lib\/supabase$/},()=>({path:'client',namespace:'local'}));
  ctx.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'export const supabase=activeClient'}));
 }}]})).outputFiles[0].text;
const data=new Map(),storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
const restart=c=>new Function('activeClient','localStorage',source+'\nreturn app;')(c,storage);
let removed=false;
const interrupted=restart({auth:a.c.auth,storage:{from(bucket){
 assert.equal(bucket,name);
 return {list:(...params)=>a.store.list(...params),remove:async paths=>{
  assert.equal(paths.length,2);
  ok(await a.store.remove(paths),'remove');
  removed=true;
  throw Error('simulated lost response');
 }};
}}});
interrupted.queueTerminalAudioCleanup(a.id,job);
await assert.rejects(interrupted.retryTerminalAudioCleanup(a.id),/simulated lost response/);
assert.ok(removed);assert.equal(count(),2);
const switched=restart(b.c);
await assert.rejects(switched.retryTerminalAudioCleanup(a.id),/account changed/);
const resumed=restart(a.c);
assert.deepEqual(resumed.exportCleanupQueue(storage,a.id),[{job_id:job}]);
await resumed.retryTerminalAudioCleanup(a.id);
assert.equal(data.size,0);assert.equal(count(),2);
assert.ok(digest(await download(a.store,path(a,other)))===digest(keep));
assert.ok(digest(await download(b.store,path(b)))===digest(peer));
console.log('PASS lost delete response, app restart and wrong-account retry retain only the active job and the peer file');
// Rehearse a separate private restore destination. Only the two still-active
// fixture objects are eligible. Never rehydrate terminal files from backup.
const target='isolated-recovery';
ok(await admin.storage.createBucket(target,{public:false}),'private test bucket');
const recovery=admin.storage.from(target);
for(const [actor,key,expected] of [[a,path(a,other),keep],[b,path(b),peer]]){
 const bytes=await download(actor.store,key);
 assert.ok(bytes.length&&digest(bytes)===digest(expected));
 await upload(recovery,key,bytes);
 const restored=await download(recovery,key);
 assert.ok(restored.length===expected.length&&digest(restored)===digest(expected));
 assert.ok((await actor.c.storage.from(target).download(key)).error);
}
assert.ok((await recovery.download(path(a))).error);
assert.ok((await recovery.download(path(a,job,1))).error);
assert.equal(count(),4);
console.log('PASS isolated restore matched both byte counts and digests and excluded terminal files');
ok(await recovery.remove([path(a,other),path(b)]),'cleanup rehearsal');
ok(await admin.storage.deleteBucket(target),'remove isolated bucket');
ok(await a.store.remove([path(a,other)]),'remove active fixture');
ok(await b.store.remove([path(b)]),'remove peer fixture');
assert.equal(count(),0);
for(const user of [a,b])ok(await user.c.auth.signOut({scope:'local'}),'sign out');
assert.equal(sql('select count(*) from auth.sessions'),'0');
console.log('PASS no temporary objects or active sessions remain');
