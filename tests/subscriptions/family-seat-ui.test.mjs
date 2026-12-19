// Render the customer panel and real service with an offline session and transport.
import {after, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="root"></div>');
Object.assign(globalThis,{window:dom.window, document:dom.window.document, IS_REACT_ACT_ENVIRONMENT:true});
const {act,createElement}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const api=globalThis.__familyFixture={};
const mocks={
 '@/lib/i18n':'export const useLanguage=()=>({language:globalThis.__familyFixture.language})',
 '@/lib/supabase':'export const supabase=globalThis.__familyFixture',
 '@/lib/secureStorage':'export const checkoutStorage={}',
 '@capacitor/core':"export const Capacitor={getPlatform:()=>globalThis.__familyFixture.platform},registerPlugin=()=>({productionCheckoutStatus:async()=>({enabled:globalThis.__familyFixture.native})})",
};
const built=await build({entryPoints:['src/components/family/FamilySubscriptionSeats.tsx'],bundle:true,
 tsconfig:'tsconfig.app.json',write:false,jsx:'automatic',format:'esm',platform:'node',plugins:[{name:'fixture',setup(b){
  b.onResolve({filter:/^react(\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
  b.onResolve({filter:/^@/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);
  b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));
 }}]});
const Panel=(await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'))).default;
const [owner,adult,familyId,membership_id,invitation_id]=Array.from({length:5},()=>crypto.randomUUID());
const adults=[{profile_id:owner,display_name:'Pat',family_role:'OWNER'},{profile_id:adult,display_name:'Lee',family_role:'ADULT'}];
const invitation={invitation_id,purchaser_id:owner,recipient_id:adult,family_id:familyId,state:'pending',expires_at:'2030-01-01T00:00:00Z'};
const host=document.getElementById('root');
let root, calls, writes;
const render=async(accountId=owner)=>act(async()=>root.render(createElement(Panel,{familyId,accountId,isOwner:accountId===owner,adults})));
const button=label=>[...host.querySelectorAll('button')].find(b=>b.textContent===label);
const click=async(label,count=1)=>act(async()=>{
 const b=button(label);
 assert.ok(b && !b.disabled,label+' missing or disabled: '+host.textContent);
 for(let i=0;i<count;i++)b.click();
});
beforeEach(async()=>{
 if(root)await act(async()=>root.unmount());
 root=createRoot(host);
 calls=[];writes=[];
 Object.assign(api,{native:true,platform:'ios',language:'en',account:owner,state:'not_requested',rows:[],fail:false,
  auth:{getSession:async()=>({data:{session:{user:{id:api.account},access_token:api.account}}})},
  functions:{invoke:async(name,{body,headers})=>{
   assert.equal(name,'apple-subscription-production');
   assert.equal(headers.Authorization,'Bearer '+api.account);
   calls.push(body.action);
   if(body.action==='status')return {data:{status:'available',checkoutEnabled:false,plan:api.account===owner?'family':'free'}};
   if(body.action==='family_list')return api.fail?{error:true}:{data:{status:'ok',result:api.rows}};
   writes.push(body);
   if(body.action==='family_invite')api.rows=[invitation];
   else if(body.action==='family_accept')api.rows=[{...invitation,state:'accepted'}];
   else if(body.action==='family_revoke')api.rows=[];
   return {data:{status:'ok',result:body.action==='family_invite'?invitation_id:true}};
  }},
  rpc:async(name,params)=>{
   calls.push(name);
   if(name==='get_my_family_adult_review')return {data:{membership_id,state:api.state}};
   writes.push([name,params]);
   api.state=name==='request_family_adult_review'?'pending':'withdrawn';
   return {data:true};
  },
 });
});
after(async()=>{await act(async()=>root.unmount());dom.window.close();delete globalThis.__familyFixture});

test('disabled native or Android build never calls billing or review',async()=>{
 api.native=false;await render();api.native=true;api.platform='android';await render(adult);
 assert.deepEqual(calls,[]);assert.equal(host.textContent,'');
});
test('review is voluntary, double tap sends one membership only, approval allows one invite while checkout paused',async()=>{
 await render();assert.ok(!button('Invite Lee'));
 await click('Request review',2);
 assert.deepEqual(writes,[['request_family_adult_review',{p_membership:membership_id}]]);
 assert.match(host.textContent,/Pending review/);assert.ok(!button('Invite Lee'));
 api.state='approved';await click('Refresh seats');await click('Invite Lee',2);
 assert.deepEqual(writes[1],{action:'family_invite',familyId,recipientId:adult});
 assert.equal(writes.length,2);assert.ok(!button('Invite Lee'));
 await click('Cancel invitation');assert.ok(button('Invite Lee'));
});
test('Spanish recipient sees inviter, accepts, can back out of or confirm withdrawal',async()=>{
 Object.assign(api,{language:'es',account:adult,state:'approved',rows:[invitation]});
 await render(adult);assert.match(host.textContent,/Pat — Invitación pendiente/);
 await click('Aceptar plaza');assert.match(host.textContent,/Plaza aceptada/);
 await click('Retirar aprobación');assert.match(host.textContent,/acceso compartido/);
 await click('Volver');assert.equal(writes.length,1);
 await click('Retirar aprobación');api.rows=[];await click('Confirmar retiro');
 assert.deepEqual(writes[1],['withdraw_family_adult_review',{p_membership:membership_id}]);
 assert.match(host.textContent,/Retirada/);assert.ok(button('Solicitar revisión'));
});
test('failed or malformed read cannot be mistaken for a spare seat',async()=>{
 api.state='approved';api.fail=true;await render();assert.ok(!button('Invite Lee'));
 api.fail=false;api.rows=[{}];await click('Refresh seats');assert.ok(!button('Invite Lee'));
 api.rows=[];api.state='unexpected';await click('Refresh seats');assert.ok(!button('Request review'));
 api.state='approved';await click('Refresh seats');assert.ok(button('Invite Lee'));
});
test('lost reply forces read-only refresh with no second mutation',async()=>{
 await render();const rpc=api.rpc;
 api.rpc=async(...args)=>{const r=await rpc(...args);if(args[1])throw Error('offline');return r};
 await click('Request review');assert.ok(!button('Request review'));assert.match(host.textContent,/Refresh before/);
 await click('Refresh seats');assert.ok(button('Withdraw request'));assert.equal(writes.length,1);
});
test('account change before invitation cannot act as new login',async()=>{
 api.state='approved';await render();api.account=adult;await click('Invite Lee');
 assert.deepEqual(writes,[]);assert.ok(!button('Invite Lee'));
});
test('unmounted account cannot replace fresh panel after delayed read',async()=>{
 const late=Promise.withResolvers();const rpc=api.rpc;
 api.rpc=()=>late.promise;await render();
 api.account=adult;api.rpc=rpc;api.state='expired';await render(adult);
 await act(async()=>late.resolve({data:{membership_id,state:'approved'}}));
 assert.match(host.textContent,/Expired/);assert.ok(!button('Invite Lee'));
});
test('expired recipient cannot accept and may decline',async()=>{
 Object.assign(api,{account:adult,state:'expired',rows:[invitation]});
 await render(adult);assert.ok(!button('Accept seat'));await click('Decline invitation');
 assert.deepEqual(writes,[{action:'family_revoke',invitationId:invitation_id}]);
});
test('stalled list times out without an invitation or automatic retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const invoke=api.functions.invoke;
 api.state='approved';api.functions.invoke=(n,p)=>p.body.action==='family_list'?new Promise(()=>{}):invoke(n,p);
 await render();await act(async()=>t.mock.timers.tick(15001));
 assert.ok(button('Refresh seats'));assert.ok(!button('Invite Lee'));
 assert.equal(calls.filter(c=>c==='status').length,1);
});

for(const language of ['en','es'])for(const actor of [owner,adult]){
 test(language+' expired '+(actor===owner?'purchaser':'recipient')+' can renew or deliberately end sharing',async()=>{
  const es=language==='es';
  Object.assign(api,{language,account:actor,state:'expired',rows:[{...invitation,state:'accepted'}]});
  await render(actor);
  assert.match(host.textContent,es?/puede reactivarse/:/can resume/);
  const withdraw=es?'Retirar aprobación vencida':'Withdraw expired approval';
  const request=es?'Solicitar revisión':'Request review';
  assert.ok(button(request));
  await click(withdraw);
  assert.ok(!button(request));
  assert.match(host.querySelector('[role=alert]').textContent,es?/otra invitación/:/new invitation/);
  await click(es?'Volver':'Go back');
  assert.deepEqual(writes,[]);
  await click(withdraw);
  api.rows=[];
  await click(es?'Confirmar retiro':'Confirm withdrawal',2);
  assert.deepEqual(writes,[['withdraw_family_adult_review',{p_membership:membership_id}]]);
  assert.ok(!button(withdraw));
  assert.ok(button(request));
  assert.match(host.textContent,es?/Retirada/:/Withdrawn/);
 });
}
