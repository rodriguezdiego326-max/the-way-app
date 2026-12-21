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
 const calls=[];let fn;
 const admin={auth:{
   getUser:async t=>{calls.push(['getUser',t]);return {data:{user:identity?{id:identity}:null},error:authError};},
   admin:{deleteUser:async id=>{calls.push(['delete',id]);if(throwDelete)throw new Error('unknown transport');return {error:deleteError};}}
 },rpc:async (name,args)=>{calls.push([name,JSON.parse(JSON.stringify(args))]);if(name==='release_closure_attempt_v1'){if(failRelease)throw new Error('release failed');return {error:null};}return {data,error:dataError};}};
 // Exact production-path code is run, with only import lines removed
 // and dependency bindings supplied by this isolated synthetic fixture.
 const src=runtime.replace(/^import .*;\s*$/gm,'');
 assert.equal((runtime.match(/^import .*;/gm)||[]).length,2);
 runInNewContext(stripTypeScriptTypes(src,{mode:'strip'}),{
  Deno:{serve:handler=>{fn=handler},env:{get:()=> 'synthetic'}},
  createClient:()=>admin,Request,Response,atob,crypto:{randomUUID:()=>attempt},
  console:{error:()=>{}}
 });
 return {calls,run:r=>fn(r)};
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
