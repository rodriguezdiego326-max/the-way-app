// In-memory client checks only. Authentication still happens on the server.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

const app=(await build({entryPoints:['src/lib/intelligenceService.ts'],bundle:true,format:'iife',
 globalName:'ask',platform:'neutral',write:false,define:{
 'import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"',
 'import.meta.env.VITE_SUPABASE_ANON_KEY':'"offline"'},
 plugins:[{name:'auth',setup(b){
  b.onResolve({filter:/^\.\/supabase$/},()=>({path:'client',namespace:'stub'}));
  b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const supabase=client;'}));
 }}]})).outputFiles[0].text;
const identity=(sid='one',id='person',renewal=0)=>({user:{id},access_token:
 'fixture.'+Buffer.from(JSON.stringify({sub:id,session_id:sid,renewal})).toString('base64url')+'.example'});
function exercise(sequence,lang='English',status=200){
 let calls=0,reads=0;
 const last=Promise.withResolvers();
 const client={auth:{getSession:async()=>{
  const index=reads++;
  if(index===2)last.resolve();
  const session=await sequence[index];
  if(session instanceof Error)throw session;
  return {data:{session}};
 }}};
 const fetch=async()=>{
  calls++;
  return Response.json(status===200?{validation_passed:true,answer_summary:'fixture-answer'}:
   {error:'upgrade_required'},{status});
 };
 const instance=runInNewContext(app+'\nask',{client,fetch,atob,AbortController,setTimeout,clearTimeout});
 const result=instance.fetchIntelligenceResponse('fixture-question',null,'simple',[],undefined,lang);
 return {result,last:last.promise,calls:()=>calls};
}
for(const [lang,warning] of [['English',/session changed.*Membership/],['Spanish',/sesión cambió.*Membresía/]]){
 test('new login before send or after reply / '+lang,async()=>{
  const early=exercise([identity(),identity('two')],lang);
  await assert.rejects(early.result,/session changed|sesión cambió/);
  assert.equal(early.calls(),0);
  for(const end of [null,identity('two'),identity('one','different'),new Error('private error'),
     {user:{id:'person'},access_token:'unreadable'}]){
   for(const status of [200,403]){
    const late=exercise([identity(),identity(),end],lang,status);
    await assert.rejects(late.result,e=>warning.test(e.message)&&!/fixture-|private error|Deep study|estudio profundo/.test(e.message));
    assert.equal(late.calls(),1);
   }
  }
 });
 test('refresh within the original login / '+lang,async()=>{
  const current=exercise([identity(),identity('one','person',1),identity('one','person',2)],lang);
  assert.equal((await current.result).answer_summary,'fixture-answer');
  assert.equal(current.calls(),1);
 });
 test('final session read cannot keep a paid reply open indefinitely / '+lang,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const wait=Promise.withResolvers();
  const pending=exercise([identity(),identity(),wait.promise],lang);
  await pending.last;
  const check=assert.rejects(pending.result,/Membership|Membresía/);
  t.mock.timers.tick(120000);
  await check;
  wait.resolve(identity());
  await Promise.resolve();
  assert.equal(pending.calls(),1);
 });
}
