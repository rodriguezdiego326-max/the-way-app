import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import ts from 'typescript';
import {createClient} from '@supabase/supabase-js';
import {fakeToken,INPUT} from './staging-export/hosted/offline-fixture.mjs';
import {fixture,loadExporter,A,FA} from './data-export-fixture.mjs';
import {addPersonalRows} from './staging-export/personal/synthetic-fixture.mjs';
import {buildDeviceWeb,validateConfig,policy} from '../../scripts/build-staging-export-device.mjs';
const compile=p=>ts.transpileModule(readFileSync(p,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const personal={};new Function('exports',compile('src/lib/dataExportPersonal.ts'))(personal);
const transport={};new Function('exports','require',compile('src/stagingExport/transport.ts'))(transport,()=>personal);
const config={publishableKey:'sb_publishable_OFFLINE_SYNTHETIC_VALUE',actorIds:INPUT.actorIds,sourceCommit:'b'.repeat(40)};
const {ORIGIN,emailFor,createExportTransport}=transport;
const json=(value,status=200,extra={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...extra}});
const pass='OFFLINE_SYNTHETIC_PASSWORD_123';
function setup({mutate,ids=INPUT.actorIds,rows={}}={}){
 const calls=[];let clock=Date.now();const issuedAt=clock;
 const send=async req=>{const u=new URL(req.url);calls.push({path:u.pathname,method:req.method,query:u.search});let response;
  if(u.pathname==='/auth/v1/token')response=json({access_token:fakeToken('A',issuedAt,{sub:ids.A}),refresh_token:'PRIVATE_REFRESH_CANARY',user:{id:ids.A,email:emailFor('A')}});
  else if(u.pathname==='/auth/v1/user')response=json({id:ids.A,email:emailFor('A'),private:'PRIVATE_PROVIDER_CANARY'});
  else if(u.pathname==='/auth/v1/logout')response=new Response(null,{status:204});
  else{const table=u.pathname.split('/').at(-1);const owner=[...u.searchParams.keys()].find(x=>!['select','order','offset','limit'].includes(x));
   const all=(rows[table]??[]).filter(r=>r[owner]===u.searchParams.get(owner).slice(3));const offset=Number(u.searchParams.get('offset')),data=all.slice(offset,offset+37);
   response=json(data,200,{'content-range':(data.length?offset+'-'+(offset+data.length-1):'*')+'/'+all.length});}
  return mutate?await mutate(req,response)??response:response;
 };
 const request=createExportTransport({...config,actorIds:ids},send,()=>clock);
 const raw=(path,options={})=>request(ORIGIN+path,{...options,headers:{apikey:config.publishableKey,authorization:'Bearer '+(options.login?config.publishableKey:fakeToken('A',issuedAt,{sub:ids.A})),...options.headers}});
 const login=()=>raw('/auth/v1/token?grant_type=password',{login:true,method:'POST',body:JSON.stringify({email:emailFor('A'),password:pass,gotrue_meta_security:{}})});
 return {request,raw,login,calls,expire:()=>clock+=4000000};
}
const query=(table,owner,value,selection='*')=>'/rest/v1/'+table+'?'+new URLSearchParams({select:selection,[owner]:'eq.'+value,order:'id.asc',offset:'0',limit:'250'});
const rejected=fn=>assert.rejects(fn,e=>e.message==='staging_export_request_denied'&&!JSON.stringify(e).includes('CANARY'));

test('real SDK and v3 collector use 48 categories without token persistence, refresh, writes or private diagnostics',async()=>{
 const {state}=fixture();addPersonalRows(state);
 const ids={A,B:config.actorIds.B,C:config.actorIds.C};const s=setup({ids,rows:state.rows});
 const client=createClient(ORIGIN,config.publishableKey,{global:{fetch:s.request},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'offline_device'}});
 const login=await client.auth.signInWithPassword({email:emailFor('A'),password:pass});assert.equal(login.error,null);assert.equal(login.data.session.refresh_token,'REFRESH_DISABLED');
 globalThis.__exportApi=client;const {exportPersonalAccountData}=await loadExporter();const result=await exportPersonalAccountData(A);
 assert.equal(Object.keys(result.export_manifest.table_counts).length,48);assert.ok(!JSON.stringify(result).includes('PRIVATE_'));
 assert.equal((await client.auth.signOut({scope:'local'})).error,null);
 assert.equal(s.calls.filter(x=>x.path==='/auth/v1/token').length,1);assert.equal(s.calls.filter(x=>x.path==='/auth/v1/logout').length,1);
 assert.ok(s.calls.every(x=>x.method==='GET'||['/auth/v1/token','/auth/v1/logout'].includes(x.path)));
 assert.ok(!s.calls.some(x=>x.query.includes('refresh_token')||x.path.includes('/rpc/')||x.path.includes('functions')));
});
test('Auth verification is mandatory before table reads and original bearer is unchanged',async()=>{
 const s=setup();const login=await s.login();const body=await login.json();assert.ok(!JSON.stringify(body).includes('PRIVATE_REFRESH_CANARY'));
 await rejected(()=>s.raw(query('profiles','id',INPUT.actorIds.A),{headers:{prefer:'count=exact'}}));assert.equal(s.calls.length,1);
 await s.raw('/auth/v1/user');const r=await s.raw(query('profiles','id',INPUT.actorIds.A),{headers:{prefer:'count=exact'}});assert.deepEqual(await r.json(),[]);
 await rejected(()=>s.raw('/auth/v1/user',{headers:{authorization:'Bearer MUTATED'}}));assert.equal(s.calls.length,3);
});
for(const path of ['/rest/v1/rpc/delete_account_data','/functions/v1/subscription','/auth/v1/admin/users','/auth/v1/token?grant_type=refresh_token','/auth/v1/logout?scope=global','/storage/v1/object/private'])test('blocks '+path+' before sending',async()=>{
 const s=setup();await s.login();await s.raw('/auth/v1/user');const n=s.calls.length;await rejected(()=>s.raw(path,{method:'POST'}));assert.equal(s.calls.length,n);
});
for(const change of ['foreign-origin','foreign-owner','wrong-columns','unbounded','duplicate-query','write','other-schema','generic-membership','not-yet-verified'])test('blocks '+change+' before sending',async()=>{
 const s=setup();await s.login();if(change!=='not-yet-verified')await s.raw('/auth/v1/user');const n=s.calls.length;
 let p=query('profiles','id',INPUT.actorIds.A),options={headers:{prefer:'count=exact'}};
 if(change==='foreign-owner')p=query('profiles','id',INPUT.actorIds.B);
 if(change==='wrong-columns')p=p.replace('select=*','select=id');if(change==='unbounded')p=p.replace('limit=250','limit=50001');
 if(change==='duplicate-query')p+='&id=eq.'+INPUT.actorIds.B;if(change==='write')options.method='PATCH';
 if(change==='other-schema')options.headers['accept-profile']='private';if(change==='generic-membership')p=query('family_profiles','id',FA);
 await rejected(()=>change==='foreign-origin'?s.request('https://production.invalid/auth/v1/user'):s.raw(p,options));assert.equal(s.calls.length,n);
});
for(const kind of ['malformed','wrong-account','invalid-algorithm','expired','network','redirect','raw-error','oversized'])test('login '+kind+' is sanitized or rejected',async()=>{
 const s=setup({mutate:async(req,response)=>{
  if(kind==='network')throw new Error('PRIVATE_PROVIDER_CANARY');
  if(kind==='malformed')return new Response('PRIVATE_PROVIDER_CANARY',{headers:{'content-type':'application/json'}});
  if(kind==='raw-error')return json({message:'PRIVATE_PROVIDER_CANARY'},403);
  if(kind==='oversized')return json({private:'a'.repeat(65537)});
  if(kind==='redirect'){Object.defineProperty(response,'redirected',{value:true});return response;}
  const b=await response.json();if(kind==='wrong-account')b.user.id=INPUT.actorIds.B;
  if(kind==='expired')b.access_token=fakeToken('A',Date.now(),{exp:1});
  if(kind==='invalid-algorithm')b.access_token=Buffer.from('{"alg":"none"}').toString('base64url')+'.'+b.access_token.split('.')[1]+'.signature';
  return json(b);
 }});
 if(kind==='raw-error'){const r=await s.login();assert.equal(r.status,400);assert.ok(!(await r.text()).includes('CANARY'));}
 else await rejected(()=>s.login());
 assert.equal(s.calls.length,1);
});
test('expiration boundary blocks reads without refreshing and permits only local signout cleanup',async()=>{
 const s=setup();await s.login();await s.raw('/auth/v1/user');s.expire();const n=s.calls.length;
 await rejected(()=>s.raw('/auth/v1/user'));assert.equal(s.calls.length,n);
 const r=await s.raw('/auth/v1/logout?scope=local',{method:'POST'});assert.equal(r.status,204);
 await rejected(()=>s.raw('/auth/v1/user'));assert.equal(s.calls.length,n+1);
});
test('Auth rejection is sanitized and cannot authorize subsequent table reads',async()=>{
 const s=setup({mutate:(req,response)=>new URL(req.url).pathname==='/auth/v1/user'?json({message:'PRIVATE_PROVIDER_CANARY'},403):response});
 await s.login();const r=await s.raw('/auth/v1/user');assert.ok(!(await r.text()).includes('CANARY'));
 const n=s.calls.length;await rejected(()=>s.raw(query('profiles','id',INPUT.actorIds.A),{headers:{prefer:'count=exact'}}));assert.equal(s.calls.length,n);
});
test('password inputs and configuration cannot open a second environment or user',async()=>{
 for(const c of [{...config,publishableKey:'sb_secret_PRIVATE'}, {...config,actorIds:{...config.actorIds,A:config.actorIds.B}}, {...config,sourceCommit:'main'}])assert.throws(()=>validateConfig(c));
 const s=setup();await rejected(()=>s.raw('/auth/v1/token?grant_type=password',{login:true,method:'POST',body:JSON.stringify({email:'real@example.com',password:pass})}));assert.equal(s.calls.length,0);
});
test('offline candidate compiles with CSP, isolated entry and no deletion, production credentials or native upload',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'export-device-'));try{
  const out=join(dir,'web'),m=await buildDeviceWeb(config,out);
  assert.equal(m.status,'OFFLINE_WEB_CANDIDATE_NOT_SIGNED');assert.equal(m.nativePackageVerified,false);assert.equal(m.liveQualification,'NOT_RUN');
  assert.ok(readFileSync(join(out,'index.html'),'utf8').includes(policy));assert.ok(m.files.length>=3);
  await assert.rejects(buildDeviceWeb(config,out),/Do not overwrite/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
