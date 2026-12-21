import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';

const here = new URL('./', import.meta.url);
const runtime = readFileSync(new URL('../../../../supabase/functions/delete-account/index.ts', here), 'utf8');
// From tests/subscriptions/release-host/customer-closure/, four directory
// ascents reach the repository root. Pin the exact previously qualified blob.
const reviewed = readFileSync(new URL('index.ts', here),'utf8');
const sql = readFileSync(new URL('session.sql', here),'utf8');
const config = readFileSync(new URL('../../../../supabase/config.toml', here),'utf8');
const blob = s => createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const uid='11111111-1111-4111-8111-111111111111';
const sid='22222222-2222-4222-8222-222222222222';
const peer='33333333-3333-4333-8333-333333333333';
const attempt='44444444-4444-4444-8444-444444444444';
function token(sub=uid,session_id=sid) {
 return 'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub,session_id})).toString('base64url')+'.testsignature';
}
function request(t=token(),method='POST',body={appVersion:'0.3.0 (364)',userId:peer,session_id:peer}) {
 return new Request('https://unit.invalid/delete-account',{method,headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'},...(method==='POST'?{body:JSON.stringify(body)}:{})});
}
function fixture({identity=uid, authError=null, data=true, dataError=null, deleteError=null, failRelease=false, throwDelete=false}={}) {
 const calls=[],logs=[];let fn;
 const admin={auth:{
   getUser:async t=>{calls.push(['getUser',t]);return {data:{user:identity?{id:identity}:null},error:authError};},
   admin:{deleteUser:async id=>{calls.push(['delete',id]);if(throwDelete)throw new Error('unknown transport');return {error:deleteError};}}
 },rpc:async (name,args)=>{calls.push([name,JSON.parse(JSON.stringify(args))]);if(name==='release_closure_attempt_v1'){if(failRelease)throw new Error('release failed');return {error:null};}return {data,error:dataError};}};
 // Exact production-path code is run, with only import lines removed
 // and dependency bindings supplied by this isolated synthetic fixture.
 const src=runtime.replace(/^import .*;\s*$/gm,'');
 assert.equal((runtime.match(/^import .*;/gm)||[]).length,2);
 runInNewContext(stripTypeScriptTypes(src,{mode:'strip'}),{
  Deno:{serve:handler=>{fn=handler},env:{get:k=>({SUPABASE_URL:'https://unit.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic-key'})[k]}},
  createClient:(url,key,options)=>{
   assert.equal(url,'https://unit.invalid');assert.equal(key,'synthetic-key');
   assert.deepEqual(JSON.parse(JSON.stringify(options)),{auth:{persistSession:false,autoRefreshToken:false}});
   return admin;
  },Request,Response,atob,Error,crypto:{randomUUID:()=>attempt},
  console:{error:(...args)=>logs.push(args)}
 });
 return {calls,logs,admin,run:r=>fn(r)};
}
test('promoted customer route byte-identical to live-qualified candidate',()=>{
 assert.equal(runtime,reviewed);assert.equal(blob(runtime),'50dc2be0a7e2269b9a719c5e64382bd6a047a6d0');
});
test('gateway remains JWT-protected and paired SQL revokes legacy bypass',()=>{
 assert.match(config,/\[functions\.delete-account\]\s*verify_jwt\s*=\s*true/);
 assert.match(sql,/revoke all on function public\.delete_account_data\(uuid,text\) from public, anon, authenticated, service_role;/);
 for(const [name,args] of [['delete_account_for_session_v1','uuid,uuid,text,uuid'],['release_closure_attempt_v1','uuid,uuid']]){
  assert.ok(sql.includes('grant execute on function public.'+name+'('+args+') to service_role;'));
 }
});
test('CORS preflight performs no auth or database operation',async()=>{
 let f=fixture(),r=await f.run(request(token(),'OPTIONS'));assert.equal(r.status,200);assert.deepEqual(f.calls,[]);
});
test('wrong HTTP method performs no auth or database operation',async()=>{
 let f=fixture(),r=await f.run(request(token(),'GET'));assert.equal(r.status,405);assert.deepEqual(f.calls,[]);
});
test('malformed bearer rejected before auth',async()=>{
 let f=fixture(),r=await f.run(request('not-a-jwt'));assert.equal(r.status,401);assert.deepEqual(f.calls,[]);
});
test('Auth refusal never invokes erasure',async()=>{
 let f=fixture({authError:{status:401}}),r=await f.run(request());assert.equal(r.status,401);assert.equal(f.calls.length,1);
});
test('wrong subject of otherwise verified bearer fails closed',async()=>{
 let f=fixture(),r=await f.run(request(token(peer,sid)));assert.equal(r.status,401);assert.equal(f.calls.length,1);
});
test('missing session rejected even for verified user',async()=>{
 let f=fixture(),r=await f.run(request(token(uid,null)));assert.equal(r.status,401);assert.equal(f.calls.length,1);
});
test('valid request ignores spoofed peer, commits paired RPC before Auth deletion',async()=>{
 let f=fixture(),r=await f.run(request());assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true});
 assert.deepEqual(f.calls,[['getUser',token()],['delete_account_for_session_v1',{p_session:sid,p_attempt:attempt,p_user_id:uid,p_app_version:'0.3.0 (364)'}],['delete',uid]]);
});
test('invalid app-version does not survive as audit text',async()=>{
 let f=fixture(),r=await f.run(request(token(),'POST',{appVersion:'sensitive free text'}));assert.equal(r.status,200);assert.equal(f.calls[1][1].p_app_version,'unknown');
});
for(const [label,opts,status,err] of [
 ['ended session',{data:false},401,'unauthorized'],
 ['lease conflict',{dataError:{code:'PT409'}},409,'deletion_in_progress'],
 ['session invalidated',{dataError:{code:'PT401'}},401,'unauthorized'],
 ['missing paired RPC',{dataError:{code:'PGRST202'}},500,'deletion_failed'],
 ['nonboolean success is refused',{data:1},500,'deletion_failed'],
 ['database timeout',{dataError:{code:'55P03'}},500,'deletion_failed']
]){
 test(label+' never invokes Auth deletion or legacy route',async()=>{
  let f=fixture(opts),r=await f.run(request());assert.equal(r.status,status);assert.equal((await r.json()).error,err);assert.equal(f.calls.length,2);assert.equal(f.calls[1][0],'delete_account_for_session_v1');
 });
}
test('definite Auth failure releases only its own attempt',async()=>{
 let f=fixture({deleteError:{name:'AuthApiError',status:500}}),r=await f.run(request());assert.equal(r.status,500);assert.deepEqual(f.calls.at(-1),['release_closure_attempt_v1',{p_user_id:uid,p_attempt:attempt}]);
});
test('unknown transport outcome keeps lease for safe retry',async()=>{
 let f=fixture({throwDelete:true}),r=await f.run(request());assert.equal(r.status,500);assert.equal(f.calls.length,3);assert.equal(f.calls.at(-1)[0],'delete');
});
test('ambiguous Auth error keeps lease',async()=>{
 let f=fixture({deleteError:{name:'AuthUnknownError'}}),r=await f.run(request());assert.equal(r.status,500);assert.equal(f.calls.length,3);
});
test('failed lease release cannot convert failed deletion into success',async()=>{
 let f=fixture({deleteError:{name:'AuthApiError',status:500},failRelease:true}),r=await f.run(request());assert.equal(r.status,500);assert.equal((await r.json()).step,'auth');
});
test('missing user and missing authorization are denied without any erasure',async()=>{
 let f=fixture({identity:null}),r=await f.run(request());assert.equal(r.status,401);assert.equal(f.calls.length,1);
 f=fixture();r=await f.run(new Request('https://unit.invalid/delete-account',{method:'POST'}));assert.equal(r.status,401);assert.deepEqual(f.calls,[]);
});
test('await both explicitly controlled operations before success',async()=>{
 const f=fixture(),data=Promise.withResolvers(),auth=Promise.withResolvers();
 f.admin.rpc=()=>{f.calls.push('data');return data.promise;};
 f.admin.auth.admin.deleteUser=()=>{f.calls.push('auth');return auth.promise;};
 const result=f.run(request()).then(r=>{f.calls.push('response');return r;});
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 await tick();assert.deepEqual(f.calls,[['getUser',token()],'data']);
 data.resolve({data:true,error:null});await tick();assert.deepEqual(f.calls,[['getUser',token()],'data','auth']);
 auth.resolve({error:null});assert.equal((await result).status,200);assert.deepEqual(f.calls,[['getUser',token()],'data','auth','response']);
});
test('all prior version normalization cases retain or scrub the exact expected metadata',async()=>{
 const versions=[[undefined,'unknown'],[null,'unknown'],['v'.repeat(80),'unknown'],
  ...['0.3.0 (363)','1.0 (1)','1.0.2 (2.3.4)'].map(v=>[v,v]),
  ...['0.3.0 (363) private','person@example.invalid','1.2 (3)\n','1.2 (003) extra','5551234567','stage-deadbeef-1234-1234','1.2 (123456789)',{},['1.2 (3)'],123].map(v=>[v,'unknown'])];
 for(const [v,want] of versions){
  const f=fixture(),r=await f.run(request(token(),'POST',{appVersion:v}));assert.equal(r.status,200);assert.equal(f.calls[1][1].p_app_version,want);
 }
 const f=fixture(),r=await f.run(new Request('https://unit.invalid/delete-account',{method:'POST',headers:{Authorization:'Bearer '+token()},body:'{'}));assert.equal(r.status,200);assert.equal(f.calls[1][1].p_app_version,'unknown');
});
test('rejected data operation reports no private details and a verified retry may proceed',async()=>{
 const f=fixture({dataError:{code:'P0001',message:'private detail'}});
 const r=await f.run(request());assert.equal(r.status,500);assert.deepEqual(await r.json(),{ok:false,error:'deletion_failed',step:'data'});assert.deepEqual(f.logs,[['account data deletion failed','P0001']]);assert.equal(f.calls.length,2);
 const retry=fixture();assert.equal((await retry.run(request())).status,200);assert.equal(retry.calls.at(-1)[0],'delete');
});
test('unexpected data or Auth exception never leaks private details',async()=>{
 for(const stage of ['data','auth']){
  const f=fixture(),fail=async()=>{throw new Error('private detail');};
  if(stage==='data')f.admin.rpc=fail;else f.admin.auth.admin.deleteUser=fail;
  const r=await f.run(request());assert.equal(r.status,500);assert.deepEqual(await r.json(),{ok:false,error:'deletion_failed',step:'unknown'});assert.deepEqual(f.logs,[['delete-account unexpected error','Error']]);
  assert.equal(f.calls.length,stage==='data'?1:2);
 }
});
test('conflict after an ambiguous Auth outcome does not repeat erasure or Auth deletion',async()=>{
 const first=fixture({throwDelete:true});assert.equal((await first.run(request())).status,500);assert.equal(first.calls.length,3);
 const retry=fixture({dataError:{code:'PT409'}});assert.equal((await retry.run(request())).status,409);assert.equal(retry.calls.length,2);
 const final=fixture();assert.equal((await final.run(request())).status,200);assert.equal(final.calls.at(-1)[0],'delete');
});
