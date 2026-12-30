import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

const church='b2317dd2-ab8a-407c-8dbb-1b38ca67593c';
const origin='https://encoder-gateway-staging.up.railway.app';
const url=origin+'/v1/encoder';
const media='rtmps://encoder.solapath.app:46286/live';
const output=await build({entryPoints:['src/lib/customEncoderGateway.ts'],bundle:true,write:false,format:'esm',platform:'node',
 define:{'import.meta.env.VITE_ENCODER_GATEWAY_ENABLED':'"true"','import.meta.env.VITE_ENCODER_GATEWAY_URL':JSON.stringify(origin),'import.meta.env.VITE_ENCODER_GATEWAY_MEDIA_BASE_URL':JSON.stringify(media)},
 plugins:[{name:'fixtures',setup(b){
  b.onResolve({filter:/^(@capacitor\/core|@\/lib\/supabase)$/},a=>({path:a.path,namespace:'fixture'}));
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:a.path==='@capacitor/core'?
   'export const Capacitor={getPlatform:()=>globalThis.fixture.platform,isNativePlatform:()=>globalThis.fixture.native}; export const CapacitorHttp={request:options=>globalThis.fixture.request(options)};':
   'export const supabase={rpc:async()=>({data:globalThis.fixture.allowed!==false}),auth:{getSession:()=>globalThis.fixture.session()}};'}));
 }}]});
const {encoderGatewayRequest:request,gatewayOrigin}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
function setup(response={url,status:200,data:{state:'staged'}}){
 const f={native:true,platform:'ios',calls:[],session:async()=>({data:{session:{access_token:'fixture-token'}},error:null}),request:async options=>{f.calls.push(options);return response;}};
 globalThis.fixture=f;return f;
}
test('native iOS uses pinned HTTPS with no redirects and no global fetch override',async()=>{
 const f=setup();assert.equal(gatewayOrigin(),origin);assert.deepEqual(await request(church,'status'),{state:'staged'});
 assert.equal(f.calls.length,1);const call=f.calls[0];assert.equal(call.url,url);assert.equal(call.method,'POST');assert.equal(call.disableRedirects,true);assert.equal(call.headers.Authorization,'Bearer fixture-token');assert.deepEqual(call.data,{churchId:church,action:'status'});
});
test('native registration returns only pinned receiving URL',async()=>{
 const f=setup({url,status:200,data:{state:'registered',serverUrl:media+'/'+church}});
 const key='test-dedicated-key-1234567890';
 assert.deepEqual(await request(church,'register',key),{state:'registered',serverUrl:media+'/'+church});
 assert.deepEqual(f.calls[0].data,{churchId:church,action:'register',key,dedicated:true});
});
test('invalid church and key are rejected before network',async()=>{
 const f=setup();await assert.rejects(request('11111111-1111-4111-8111-111111111111','status'),/gateway_unavailable/);
 await assert.rejects(request(church,'register','short'),/gateway_invalid/);assert.equal(f.calls.length,0);
});
test('HTTP failures are categorized, unsafe destination and unexpected URL denied',async()=>{
 for(const [status,error] of [[401,'gateway_auth'],[403,'gateway_forbidden'],[409,'gateway_conflict'],[503,'gateway_http']]){
  setup({url,status,data:{error:'fixture'}});await assert.rejects(request(church,'status'),new RegExp(error));
 }
 setup({url:'https://example.org',status:200,data:{state:'staged'}});await assert.rejects(request(church,'status'),/gateway_response/);
 setup({url,status:200,data:{state:'registered',serverUrl:'rtmps://example.org:46286/live/'+church}});await assert.rejects(request(church,'status'),/gateway_response/);
});
test('missing session and native transport failures are distinct',async()=>{
 const f=setup();f.session=async()=>({data:{session:null},error:null});await assert.rejects(request(church,'status'),/sign_in_required/);assert.equal(f.calls.length,0);
 const g=setup();g.request=async()=>{throw Error('raw credential must never appear');};await assert.rejects(request(church,'status'),{message:'gateway_native_transport'});
});
test('web transport retains redirect restrictions and does not call native bridge',async()=>{
 const f=setup();f.native=false;f.platform='web';
 const previous=globalThis.fetch;
 try{
  globalThis.fetch=async (target,opts)=>{assert.equal(target,url);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');return new Response(JSON.stringify({state:'staged'}),{status:200});};
  assert.deepEqual(await request(church,'status'),{state:'staged'});assert.equal(f.calls.length,0);
 }finally{globalThis.fetch=previous;}
});

test('a restricted account cannot register a key from the client',async()=>{
 const f=setup();f.allowed=false;
 await assert.rejects(request(church,'register','a'.repeat(32)),/gateway_forbidden/);
 assert.equal(f.calls.length,0);
});
