import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
const require=createRequire(import.meta.url);
const source=fileURLToPath(new URL('../../supabase/functions/apple-subscription-sandbox/',import.meta.url));
const reference=fileURLToPath(new URL('./hosted-sandbox/',import.meta.url));
const output=await build({entryPoints:[join(source,'index.ts')],bundle:true,write:false,format:'cjs',platform:'node',plugins:[{name:'isolated-dependencies',setup(b){
 b.onResolve({filter:/^npm:@supabase\/supabase-js@/},()=>({path:'supabase',namespace:'fixture'}));
 b.onResolve({filter:/^\.\/apple-verifier\.mjs$/},args=>args.importer===join(source,'index.ts')?{path:'verifier',namespace:'fixture'}:undefined);
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='supabase'?'export const createClient=(...args)=>globalThis.fixtureCreateClient(...args);':'export const SignedDataVerifier=globalThis.FixtureVerifier;',loader:'js'}));
 b.onResolve({filter:/^npm:/},({path})=>{const m=path.match(/^npm:(@[^/]+\/[^@/]+|[^@/]+)@[^/]+(\/.*)?$/);return {path:require.resolve(m[1]+(m[2]??'')),external:true};});
}}]});
const owner='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const sample=()=>({environment:'Sandbox',bundleId:'com.rfgforge.solapath',appAccountToken:owner,productId:'com.rfgforge.solapath.plus.monthly',type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'200000123456',originalTransactionId:'200000123450',expiresDate:Date.now()+3600000,signedDate:Date.now()});
function harness(config={}){
 const calls={auth:0,role:0,verify:0,writes:[]},logs=[];let handler;
 class FixtureVerifier{
  verifyJWT(){} verifyCertificateChainWithoutCaching(){} checkOCSPStatus(){} checkDates(){}
  async verifyAndDecodeTransaction(){calls.verify++;if(config.verificationError)throw Error('PRIVATE_FIXTURE_ERROR');return {...sample(),...config.tx};}
 }
 const fixtureCreateClient=(_url,key)=>key==='fixture-service'?{
  rpc:(name,args)=>({abortSignal:async()=>{calls.writes.push({name,args});return {data:config.persistence??'stored',error:config.persistenceError??null};}}),
 }:{auth:{getUser:async()=>{calls.auth++;return config.invalidSession?{data:{user:null},error:{}}:{data:{user:{id:owner}},error:null};}},rpc:async()=>{calls.role++;return {data:Object.hasOwn(config,'role')?config.role:'APP_OWNER',error:config.roleError??null};}};
 runInNewContext(output.outputFiles[0].text,{require,module:{exports:{}},exports:{},Request,Response,AbortController,setTimeout,clearTimeout,console:{info:v=>logs.push(v)},FixtureVerifier,fixtureCreateClient,Deno:{env:{get:name=>({SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',SUPABASE_ANON_KEY:'fixture-anon'})[name]},serve:fn=>{handler=fn;}}});
 const request=(body={signedTransaction:'fixture.signed.transaction'},headers={Authorization:'Bearer fixture-session'},method='POST')=>handler(new Request('https://fixture.invalid',{method,headers,...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{})}));
 return {request,calls,logs};
}
test('transaction deployment uses exact verified compatibility modules and pinned trust root',()=>{
 for(const name of ['apple-verifier.mjs','crypto-compat.ts','jwt-compat.ts','verifier-diagnostics.ts','APPLE-LICENSE.txt','appleRoot.ts'])assert.equal(readFileSync(join(source,name),'utf8'),readFileSync(join(reference,name),'utf8'));
 const entry=readFileSync(join(source,'index.ts'),'utf8');
 assert.match(entry,/SignedDataVerifier\(\[root\], true, Environment\.SANDBOX, 'com\.rfgforge\.solapath', undefined\)/);
 assert.match(entry,/63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179/);
});
test('missing or invalid bearer cannot reach Apple verification or persistence',async()=>{
 for(const [config,headers] of [[{},{}],[{invalidSession:true},{Authorization:'Bearer fixture-session'}]]){
  const h=harness(config),r=await h.request(undefined,headers);
  assert.equal(r.status,401);assert.equal(h.calls.role,0);assert.equal(h.calls.verify,0);assert.equal(h.calls.writes.length,0);
 }
});
test('only an authenticated active APP_OWNER gate can reach verification',async()=>{
 for(const config of [{role:null},{role:'APP_ADMIN'},{role:'APP_FINANCE'},{role:'APP_OWNER',roleError:{}}]){
  const h=harness(config);assert.equal((await h.request()).status,403);
  assert.equal(h.calls.verify,0);assert.equal(h.calls.writes.length,0);
 }
});
test('verified owner sample and exact duplicate retain grantsAccess false and bound persistence',async()=>{
 for(const persistence of ['stored','already_stored']){
  const h=harness({persistence}),r=await h.request(),data=await r.json();
  assert.equal(r.status,200);assert.equal(data.verified,true);assert.equal(data.grantsAccess,false);assert.equal(data.environment,'Sandbox');assert.equal(data.persistence.outcome,persistence);
  assert.equal(h.calls.auth,1);assert.equal(h.calls.role,1);assert.equal(h.calls.verify,1);assert.equal(h.calls.writes.length,1);
  const write=h.calls.writes[0];assert.equal(write.name,'record_apple_sandbox_transaction');assert.equal(write.args.p_user_id,owner);assert.equal(write.args.p_app_account_token,owner);
  assert.equal(write.args.p_signed_payload_hash,createHash('sha256').update('fixture.signed.transaction').digest('hex'));
 }
});
test('wrong owner, production, bundle, product or shared ownership never persists',async()=>{
 for(const tx of [{appAccountToken:'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee'},{environment:'Production'},{bundleId:'other.app'},{productId:'other.product'},{inAppOwnershipType:'FAMILY_SHARED'}]){
  const h=harness({tx});assert.equal((await h.request()).status,400);assert.equal(h.calls.writes.length,0);
 }
});
test('verification failure exposes no raw error or transaction and never persists',async()=>{
 const h=harness({verificationError:true}),r=await h.request({signedTransaction:'PRIVATE_FIXTURE_TRANSACTION'});
 assert.equal(r.status,400);assert.deepEqual(await r.json(),{error:'verification_failed'});assert.equal(h.calls.writes.length,0);
 assert.doesNotMatch(JSON.stringify(h.logs),/PRIVATE_FIXTURE|fixture-session|fixture-service/);
});
test('oversized and malformed requests cannot reach the verifier',async()=>{
 for(const [body,status] of [['x'.repeat(32769),413],['{',400],['null',400],[{signedTransaction:123},400]]){
  const h=harness();assert.equal((await h.request(body)).status,status);assert.equal(h.calls.verify,0);assert.equal(h.calls.writes.length,0);
 }
});
test('unsupported methods and CORS preflight do not perform auth or writes',async()=>{
 for(const [method,status] of [['GET',405],['OPTIONS',204]]){
  const h=harness();assert.equal((await h.request(undefined,{},method)).status,status);assert.equal(h.calls.auth,0);assert.equal(h.calls.writes.length,0);
 }
});
test('conflicting or ambiguous storage is never reported as stored',async()=>{
 for(const [config,expected] of [[{persistence:'conflict'},'conflict'],[{persistence:'rejected'},'rejected'],[{persistence:'unexpected'},'unknown'],[{persistenceError:{}},'unknown']]){
  const h=harness(config),data=await(await h.request()).json();assert.equal(data.persistence.outcome,expected);assert.equal(data.grantsAccess,false);
 }
});
