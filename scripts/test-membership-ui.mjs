import assert from 'node:assert/strict';
import test from 'node:test';
import {fixtures} from './membership-ui-fixtures.mjs';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
const dom=new JSDOM('<div id="root"></div>',{url:'https://solapath.example'});
for(const key of ['window','document','navigator','HTMLElement','Node']) Object.defineProperty(globalThis,key,{value:key==='window'?dom.window:dom.window[key],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const fixture=globalThis.__membership={language:'en',error:false,access:{owner:false,subscription:true,translation:false},links:[],billing:{enabled:false},purchases:[],restores:0};
const result=await build({entryPoints:['src/screens/MembershipScreen.tsx'],bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.MODE':'"production"'},mainFields:['module','main'],jsx:'automatic',plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/^react(?:\/|$)/},args=>({path:pathToFileURL(require.resolve(args.path)).href,external:true}));
 b.onResolve({filter:/^(@\/|@capacitor\/)/},args=>fixtures[args.path]?{path:args.path,namespace:'fixture'}:undefined);
 b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:fixtures[args.path],loader:'js'}));
}}]});
const {default:Screen}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
const host=document.getElementById('root');
const button=label=>[...host.querySelectorAll('button')].find(b=>b.textContent===label);
test('member preview shows Apple prices, toggles intervals, keeps checkout disabled and returns to profile',async()=>{
 let back=0;const root=createRoot(host);
 await act(async()=>root.render(createElement(Screen,{onBack:()=>back++})));
 assert.match(host.textContent,/Complimentary personal subscription access/);
 assert.match(host.textContent,/\$5.99 per month/);
 assert.equal(button('Subscriptions coming soon').disabled,true);
 assert.match(host.textContent,/Trial availability will be confirmed/);
 await act(async()=>button('Yearly').click());
 assert.match(host.textContent,/\$49.99 per year, billed annually/);
 assert.equal(button('Yearly').getAttribute('aria-pressed'),'true');
 await act(async()=>button('Manage Apple subscriptions').click());
 assert.deepEqual(fixture.links,['https://apps.apple.com/account/subscriptions']);
 assert.match(host.textContent,/Deleting your SOLAPATH account does not cancel an Apple subscription/);
 assert.match(host.textContent,/24 hours before the trial ends/);
 assert.match(host.textContent,/do not buy again/);
 await act(async()=>button('Request an Apple refund').click());
 assert.equal(fixture.links.at(-1),'https://support.apple.com/118223');
 await act(async()=>host.querySelector('[aria-label="Back to profile"]').click());assert.equal(back,1);
 await act(async()=>root.unmount());
});
test('Spanish errors are recoverable and do not falsely report access or trial eligibility',async()=>{
 fixture.language='es';fixture.error=true;const root=createRoot(host);
 await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));
 assert.match(host.textContent,/No pudimos confirmar tu acceso/);
 assert.match(host.textContent,/Precio no disponible/);
 assert.equal(button('Actualizar detalles de los planes').disabled,false);
 fixture.error=false;fixture.access={owner:true,subscription:false,translation:false};
 await act(async()=>button('Actualizar detalles de los planes').click());
 assert.match(host.textContent,/Propietario de la aplicación · Acceso completo gratuito/);
 assert.equal(button('Suscripciones próximamente').disabled,true);
 assert.match(host.textContent,/Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple/);
 assert.match(host.textContent,/24 horas antes/);
 assert.match(host.textContent,/no vuelvas a comprar/);
 assert.ok(button('Solicitar un reembolso a Apple'));
 await act(async()=>root.unmount());
});

test('both purchase actions remain unavailable until billing release status is enabled',async()=>{
 fixture.language='en';fixture.error=false;fixture.billing={enabled:true,checkoutEnabled:true,plan:'personal_plus'};
 const root=createRoot(host);await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));
 assert.match(host.textContent,/Verified paid plan: Personal Plus/);
 const buy=button('Continue with Apple');assert.equal(buy.disabled,false);
 await act(async()=>buy.click());assert.deepEqual(fixture.purchases,['com.rfgforge.solapath.plus.monthly']);
 assert.match(host.textContent,/Receipt verified. Check Apple subscriptions for your billing dates/);
 assert.doesNotMatch(host.textContent,/Subscription verified/);
 await act(async()=>button('Restore purchases').click());assert.equal(fixture.restores,1);
 fixture.billing={enabled:false};
 await act(async()=>button('Refresh plan details').click());
 assert.equal(button('Subscriptions coming soon').disabled,true);
 assert.equal(button('Restore purchases — coming soon').disabled,true);
 await act(async()=>root.unmount());
});

for(const [language,paused,restore,yearly] of [
 ['en','New purchases paused','Restore purchases','Yearly'],
 ['es','Compras nuevas en pausa','Restaurar compras','Anual'],
]) test('checkout pause keeps the verified plan and Restore visible in '+language,async()=>{
 fixture.language=language;fixture.billing={enabled:true,checkoutEnabled:false,plan:'family',
  askAllowance:{day:new Date().toISOString().slice(0,10),remaining:0,limit:29}};
 fixture.access={owner:false,subscription:false,translation:false};fixture.error=false;
 const root=createRoot(host), buys=fixture.purchases.length, restores=fixture.restores;
 await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));
 try {
  assert.match(host.textContent,language==='en'?/Verified paid plan: Family/:/Plan de pago verificado: Familia/);
  assert.match(host.textContent,language==='en'?/0 of 29 requests left/:/Quedan 0 de 29 solicitudes/);
  assert.match(host.textContent,/00:00 UTC/);
  for(const yearlyMode of [false,true]){
   if(yearlyMode)await act(async()=>button(yearly).click());
   const actions=[...host.querySelectorAll('button')].filter(b=>b.textContent===paused);
   assert.equal(actions.length,2);
   for(const action of actions){assert.equal(action.disabled,true);action.click()}
  }
  assert.equal(fixture.purchases.length,buys);
  assert.equal(button(restore).disabled,false);
  await act(async()=>button(restore).click());
  assert.equal(fixture.restores,restores+1);
 } finally {await act(async()=>root.unmount())}
});

for(const es of [false,true]) test('receipt check stays separate from failed Restore in '+(es?'Spanish':'English'),async()=>{
 const lookup=es?'Verificar recibos':'Check receipts',restore=es?'Restaurar compras':'Restore purchases';
 fixture.language=es?'es':'en';fixture.billing={enabled:false};fixture.checks=0;fixture.syncFails=true;
 const root=createRoot(host), buys=fixture.purchases.length, restores=fixture.restores;
 try {
  await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));
  assert.equal(button(lookup),undefined);
  fixture.billing={enabled:true,checkoutEnabled:false,plan:'free'};
  await act(async()=>button(es?'Actualizar detalles de los planes':'Refresh plan details').click());
  assert.equal(button(lookup).disabled,false);
  await act(async()=>button(restore).click());
  assert.equal(fixture.checks,0);
  assert.ok(host.textContent.includes(lookup));
  assert.match(host.textContent,es?/No se pudieron restaurar las compras/:/Restore failed/);
  fixture.checkFails=true;
  await act(async()=>button(lookup).click());
  assert.match(host.textContent,es?/No se pudieron verificar los recibos/:/Could not check receipts/);
  assert.doesNotMatch(host.textContent,/private/);
  fixture.checkFails=false;
  fixture.recoveryResult={verified:0,unresolved:0};
  await act(async()=>button(lookup).click());
  assert.match(host.textContent,es?/No se encontraron recibos/:/No receipts found/);
  fixture.recoveryResult={verified:1,unresolved:1};
  await act(async()=>button(lookup).click());
  assert.match(host.textContent,es?/No se pudieron verificar algunas compras/:/Some purchases could not be verified/);
  fixture.recoveryResult={verified:1,unresolved:0};
  await act(async()=>button(lookup).click());
  assert.match(host.textContent,es?/Recibos verificados/:/Receipts verified/);
  assert.match(host.textContent,es?/Plan de pago verificado: Gratis/:/Verified paid plan: Free/);
  assert.equal(fixture.checks,4);
  assert.equal(fixture.restores,restores+1);
  assert.equal(fixture.purchases.length,buys);
 } finally {
  fixture.syncFails=fixture.checkFails=false;delete fixture.recoveryResult;fixture.billing={enabled:false};
  await act(async()=>root.unmount());
 }
});

test('account deletion subscription disclosure remains bilingual and optional',async()=>{
 const {readFileSync}=await import('node:fs');
 const privacy=readFileSync('src/screens/PrivacyCenterScreen.tsx','utf8');
 assert.match(privacy,/section === 'delete'[\s\S]*?<AccountDeletionScreen [^>]*userId=\{profile.id\}/);
 const source=readFileSync('src/screens/AccountDeletionScreen.tsx','utf8');
 assert.match(source,/Deleting your SOLAPATH account does not cancel an Apple subscription/);
 assert.match(source,/Eliminar tu cuenta de SOLAPATH no cancela una suscripción de Apple/);
 assert.match(source,/https:\/\/apps\.apple\.com\/account\/subscriptions/);
 assert.match(source,/You can continue deleting your account without cancelling or waiting for expiration/);
 assert.match(source,/const confirmWord = es \? 'ELIMINAR' : 'DELETE'/);
 assert.match(source,/disabled=\{deleteConfirm !== confirmWord \|\| deleting\}/);
});

test('standard build excludes the dedicated customer Sandbox module',()=>{
 assert.ok(!result.outputFiles[0].text.includes('apple-customer-sandbox'));
 assert.ok(!result.outputFiles[0].text.includes('Internal test only.'));
});

test('customer Sandbox is clearly labeled in both languages, preserves Restore, and never calls paid billing',async()=>{
 const sandbox=globalThis.__customerSandboxUI={enabled:false,actions:[],plan:'free'};
 const local={
  ...fixtures,
  '../lib/customerSandboxSession':"export const supabase={auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};",
  '../lib/customerSandbox':`
   const f=globalThis.__customerSandboxUI;
   export const familyRefundSubmitted=s=>s?.sandboxPlan==="family" && f.refunds===1;
   export const canRequestFamilyRefund=s=>s?.sandboxPlan==="family"&&!s.checkoutEnabled&&!familyRefundSubmitted(s);
   export const requestFamilyRefund=async()=>{f.refunds++;return "submitted"};
   export const sandboxStatus=async()=>({sandboxPlan:f.plan,checkoutEnabled:f.enabled,expiresAt:null});
   export const watchSandboxTransactions=notify=>{f.notify=notify;return ()=>{f.notify=null}};
   export const sandboxRenewalStatus=async()=>{f.checks++;return sandboxStatus()};
   export const sandboxProducts=async()=>[{id:'com.rfgforge.solapath.family.monthly',price:'$'+'9.99'}];
   export const sandboxStepNotice=(e,es)=>e===f.failure?(es?'Error de prueba':'Test failure'):null;
   export const sandboxAction=async(...args)=>{f.actions.push(args);if(f.failure)throw f.failure;if(args[0]==='refresh'||f.emptyRestore)return 'empty';f.plan='family';return 'recorded'};
  `
 };
 const code=await build({entryPoints:['src/screens/CustomerSandboxMembership.tsx'],bundle:true,write:false,
   format:'esm',platform:'node',mainFields:['module','main'],define:{'import.meta.env.MODE':'"customer-sandbox"'},jsx:'automatic',
   plugins:[{name:'sandbox-ui',setup(b){
    b.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
    b.onResolve({filter:/.*/},a=>Object.hasOwn(local,a.path)?{path:a.path,namespace:'fixture'}:undefined);
    b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:local[a.path]}));
   }}]});
 const {default:Sandbox}=await import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64'));
 const paidCount=fixture.purchases.length+fixture.restores;
 for(const language of ['en','es']){
   fixture.language=language;sandbox.enabled=false;sandbox.plan='free';sandbox.actions=[];sandbox.checks=0;sandbox.refunds=0;
   const es=language==='es',root=createRoot(host);
   await act(async()=>root.render(createElement(Sandbox,{es,onBack:()=>{}})));
   assert.match(host.textContent,/Apple Sandbox/);
   assert.equal(sandbox.checks,1);
   Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
   sandbox.plan='family';
   await act(async()=>sandbox.notify());
   assert.match(host.textContent,es?/Plan de prueba · Familia/:/Test plan · Family/);
   assert.equal(sandbox.checks,2);
   const refund=()=>button(es?'Solicitar reembolso de prueba':'Request Sandbox refund');
   await act(async()=>refund().click());
   assert.equal(sandbox.refunds,1);
   assert.match(host.textContent,es?/Se solicitó el reembolso de prueba/:/Sandbox refund requested/);
   assert.equal(refund(),undefined);
   assert.match(host.textContent,es?/Plan de prueba · Familia/:/Test plan · Family/);
   sandbox.plan='free';
   await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
   assert.equal(sandbox.checks,3);
   assert.doesNotMatch(host.textContent,/Se solicitó el reembolso de prueba|Sandbox refund requested/);
   assert.equal(refund(),undefined);
   assert.deepEqual(sandbox.actions,[]);
   assert.match(host.textContent,es?/Solo para pruebas internas/:/Internal test only/);
   const buy=()=>[...host.querySelectorAll('button')].find(b=>b.textContent.includes('9.99'));
   assert.ok(buy().disabled);
   sandbox.failure=new Error('private error information');
   await act(async()=>button(es?'Verificar recibos':'Verify receipts').click());
   assert.equal(host.querySelector('[role=status]').textContent,es?'Error de prueba':'Test failure');
   assert.deepEqual(sandbox.actions.map(a=>a[0]),['refresh']);
   assert.ok(buy().disabled);
   sandbox.failure=null;sandbox.actions=[];
   sandbox.emptyRestore=true;
   await act(async()=>button(es?'Restaurar compras de prueba':'Restore Sandbox purchases').click());
   assert.match(host.querySelector('[role=status]').textContent,es?/Sincronización con Apple completada/:/Apple sync completed/);
   assert.match(host.textContent,es?/Plan de prueba · Gratis/:/Test plan · Free/);
   assert.ok(buy().disabled);
   assert.deepEqual(sandbox.actions.map(a=>a[0]),['restore']);
   sandbox.emptyRestore=false;sandbox.actions=[];
   await act(async()=>button(es?'Verificar recibos':'Verify receipts').click());
   assert.match(host.querySelector('[role=status]').textContent,es?/^No se encontraron transacciones de prueba/:/^No eligible Sandbox transactions/);
   assert.match(host.textContent,es?/Plan de prueba · Gratis/:/Test plan · Free/);
   assert.ok(buy().disabled);
   assert.deepEqual(sandbox.actions.map(a=>a[0]),['refresh']);
   sandbox.actions=[];
   await act(async()=>button(es?'Restaurar compras de prueba':'Restore Sandbox purchases').click());
   assert.doesNotMatch(host.textContent,/Test failure|Error de prueba/);
   assert.equal(sandbox.actions[0][0],'restore');
   assert.match(host.textContent,es?/Plan de prueba · Familia/:/Test plan · Family/);
   sandbox.enabled=true;
   await act(async()=>button(es?'Actualizar estado':'Reload status').click());
   assert.equal(buy().disabled,false);
   assert.equal(refund(),undefined);
   await act(async()=>buy().click());
   assert.deepEqual(sandbox.actions[1],['buy','com.rfgforge.solapath.family.monthly']);
   assert.equal(fixture.purchases.length+fixture.restores,paidCount);
   await act(async()=>root.unmount());
   assert.equal(sandbox.notify,null);
   delete document.visibilityState;
 }
 delete globalThis.__customerSandboxUI;
});

for(const es of [false,true]){
 const language=es?'es':'en', refresh=es?'Actualizar detalles de los planes':'Refresh plan details';
 const check=es?'Verificar recibos':'Check receipts',restore=es?'Restaurar compras':'Restore purchases';
 const buyButtons=()=>[...host.querySelectorAll('section button')].filter(b=>b.closest('section').querySelector('h3'));
 const locked=async()=>{
  const buttons=buyButtons();assert.equal(buttons.length,2);
  for(const b of buttons){assert.equal(b.disabled,true);b.click()}
  for(const name of [check,restore])assert.equal(button(name).disabled,false);
 };
 const screen=async (run)=>{
  const saved={...fixture};
  Object.assign(fixture,{language,access:{owner:false,subscription:false,translation:false},error:false,
   billing:{enabled:true,plan:'personal_plus',checkoutEnabled:true},purchases:[],checks:0,restores:0});
  const root=createRoot(host);
  try{await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));await run()}
  finally{await act(async()=>root.unmount());for(const key of Object.keys(fixture))delete fixture[key];Object.assign(fixture,saved)}
 };
 const click=async b=>act(async()=>{b.click()});
 test(language+' distinguishes joining a household from accepting a paid seat',()=>screen(async()=>{
  for(const annual of [false,true]){
   if(annual)await click(button(es?'Anual':'Yearly'));
   const [plus,family]=buyButtons().map(b=>b.closest('section').textContent);
   assert.match(plus,es?/Estudio profundo para preguntas bíblicas/:/Deep Study for Bible questions/);
   assert.doesNotMatch(plus,/REACH|ALCANCE|eligibility review|revisión de elegibilidad/i);
   assert.match(family,es?/Unirte al hogar no activa el acceso de pago/:/Joining a household does not start paid access/);
   assert.match(family,es?/Ambos adultos deben pasar una revisión/:/Both adults need an eligibility review/);
   assert.match(family,es?/aceptar otra invitación/:/accept a separate invitation/);
  }
  assert.deepEqual(fixture.purchases,[]);
 }));
 test(language+' lost Family access refreshes the current plan without reopening checkout',()=>screen(async()=>{
  const day=new Date().toISOString().slice(0,10);
  fixture.billing={enabled:true,checkoutEnabled:true,plan:'free',askAllowance:{day,viaFamily:true,remaining:2,limit:17}};
  await click(button(refresh));
  const shared=es?'Un plan Familia compartido':'A shared Family plan';
  assert.ok(host.textContent.includes(shared));
  fixture.accessChange={enabled:true,checkoutEnabled:true,plan:'free',askAllowance:{day,remaining:0,limit:1}};
  await click(buyButtons()[1]);
  assert.deepEqual(fixture.seenAccess,{plan:'free',shared:true,balanceDay:day,balanceLimit:17});
  assert.ok(host.textContent.includes(es?'Tu plan o acceso compartido cambió':'Your plan or shared access changed'));
  assert.ok(!host.textContent.includes(shared));
  assert.equal(fixture.savedReview,undefined);
  assert.deepEqual(fixture.purchases,[]);
  assert.equal(button(restore).disabled,false);
  fixture.outcome='cancelled';
  await click(buyButtons()[0]);
  assert.deepEqual(fixture.purchases,['com.rfgforge.solapath.plus.monthly']);
 }));
 test(language+' a missing displayed balance stops checkout with Restore available',()=>screen(async()=>{
  const day=new Date().toISOString().slice(0,10);
  fixture.billing={enabled:true,checkoutEnabled:true,plan:'free',askAllowance:{day,remaining:1,limit:1}};
  await click(button(refresh));
  fixture.missingBalance=true;
  fixture.accessChange={enabled:true,checkoutEnabled:true,plan:'free'};
  await click(buyButtons()[0]);
  assert.deepEqual(fixture.seenAccess,{plan:'free',shared:false,balanceDay:day,balanceLimit:1});
  assert.ok(host.textContent.includes(es?'No pudimos confirmar tu límite diario':'We could not confirm your daily Ask limit'));
  assert.equal(button(restore).disabled,false);
  assert.equal(fixture.savedReview,undefined);
  assert.deepEqual(fixture.purchases,[]);
 }));
 test(language+' displays daily limits for each plan, rechecks changes and hides paused offers',()=>screen(async()=>{
  const unit=es?'consultas diarias':'Ask SOLAPATH requests';
  const checkLimits=()=>{
   assert.ok(host.textContent.includes(es?'1 consulta diaria':'1 Ask SOLAPATH request'));
   assert.ok(host.textContent.includes('00:00 UTC'));
   assert.ok(host.textContent.includes(es?'reflexiones diarias comparten un límite':'daily reflections share one limit'));
   assert.ok(host.textContent.includes(es?'incluso sin respuesta':'even if no answer arrives'));
   const cards=buyButtons().map(b=>b.closest('section'));
   assert.ok(cards[0].textContent.includes('17 '+unit));
   assert.ok(cards[1].textContent.includes('29 '+unit));
  };
  checkLimits();await click(button(es?'Anual':'Yearly'));checkLimits();
  fixture.outcome='changed';
  await click(buyButtons()[1]);
  assert.deepEqual(fixture.shown,{free:1,personal_plus:17,family:29});
  assert.ok(host.textContent.includes(es?'Los límites cambiaron':'Plan limits changed'));
  assert.ok(host.textContent.includes('31 '+unit));
  fixture.billing.checkoutEnabled=false;await click(button(refresh));
  assert.ok(!host.textContent.includes(unit));assert.ok(!host.textContent.includes('00:00 UTC'));
  await locked();
 }));
 for(const item of require('../tests/subscriptions/evidence/APPLE-LAUNCH-READBACK-2026-12-15.json').products){
  test(language+' reviewer path matches the recorded Apple identifier, interval, disclosures and links / '+item.productId,()=>screen(async()=>{
   const annual=item.duration==='1 year',family=item.productId.includes('.family.');
   assert.equal(item.duration,annual?'1 year':'1 month');
   assert.equal(item.productId,'com.rfgforge.solapath.'+(family?'family.':'plus.')+(annual?'annual':'monthly'));
   assert.equal(item.url,'https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/'+item.appleId);
   const interval=annual?(es?'Anual':'Yearly'):(es?'Mensual':'Monthly');
   fixture.outcome='cancelled';fixture.links=[];
   await click(button(interval));
   assert.equal(button(interval).getAttribute('aria-pressed'),'true');
   const buy=buyButtons()[family?1:0],card=buy.closest('section');
   assert.equal(card.querySelector('h3').textContent,family?(es?'Familia':'Family'):'Personal Plus');
   assert.ok(card.textContent.includes(annual?(es?'$49.99 al año':'$49.99 per year'):(es?'$5.99 al mes':'$5.99 per month')));
   assert.ok(card.textContent.includes(family?'29 ':'17 '));
   assert.match(host.textContent,es?/renovación automática/:/auto-renewable/);
   assert.match(host.textContent,es?/no cancela una suscripción de Apple/:/does not cancel an Apple subscription/);
   assert.ok(!button(restore).disabled);
   await click(buy);
   assert.deepEqual(fixture.purchases,[item.productId]);
   assert.equal(fixture.savedReview,undefined);
   assert.match(host.textContent,es?/Compra cancelada/:/Purchase cancelled/);
   for(const label of es?['Administrar suscripciones de Apple','Solicitar un reembolso a Apple','Términos estándar de Apple','Política de privacidad']:
    ['Manage Apple subscriptions','Request an Apple refund','Apple standard terms','Privacy policy'])await click(button(label));
   assert.deepEqual(fixture.links,['https://apps.apple.com/account/subscriptions','https://support.apple.com/118223',
    'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/','https://solapath.app/privacy']);
  }));
 }
 test(language+' help links work with checkout paused and a failed link allows retry',()=>screen(async()=>{
  fixture.links=[];
  fixture.billing={...fixture.billing,checkoutEnabled:false};
  await click(button(refresh));
  const panel=host.querySelector('nav');
  assert.equal(panel.getAttribute('aria-label'),es?'Ayuda y políticas':'Support and policies');
  const labels=es?['Términos estándar de Apple','Términos de SOLAPATH','Política de privacidad','Ayuda de SOLAPATH','Cómo eliminar tus datos']:
    ['Apple standard terms','SOLAPATH terms','Privacy policy','SOLAPATH support','How to delete your data'];
  const urls=['https://www.apple.com/legal/internet-services/itunes/dev/stdeula/',...['terms','privacy','support','delete-data'].map(p=>'https://solapath.app/'+p)];
  assert.deepEqual([...panel.querySelectorAll('button')].map(b=>b.textContent),labels);
  fixture.failedLink=urls[3];
  await click(button(labels[3]));
  assert.match(host.querySelector('[role=alert]').textContent,es?/No se pudo abrir/:/Could not open/);
  assert.ok(!host.textContent.includes('private navigation'));
  fixture.failedLink=null;
  for(const name of labels)await click(button(name));
  assert.equal(host.querySelector('[role=alert]'),null);
  assert.deepEqual(fixture.links,urls);
  assert.deepEqual(fixture.purchases,[]);
  assert.equal(fixture.restores,0);
  assert.equal(fixture.checks,0);
  await locked();
 }));
 test(language+' preflight failure leaves Restore available and waits for a new tap',()=>screen(async()=>{
  fixture.outcome='preflight';
  await click(buyButtons()[1]);
  assert.ok(host.textContent.includes(es?'No se abrió la compra de Apple':'Apple checkout did not open'));
  assert.equal(button(restore).disabled,false);
  assert.equal(fixture.savedReview,undefined);
  await click(button(refresh));
  assert.equal(fixture.purchases.length,1);
  fixture.outcome='cancelled';
  await click(buyButtons()[0]);
  assert.equal(fixture.purchases.length,2);
  assert.equal(fixture.restores,0);
 }));
 test(language+' stale and missing Apple offers block the sheet and require a new explicit tap',()=>screen(async()=>{
  for(const [kind,message] of [['quote_changed',es?'Apple actualizó':'Apple updated'],
   ['quote_unavailable',es?'No pudimos confirmar el precio':'Could not confirm the Apple price']]){
   fixture.quoteError=kind;
   await click(buyButtons()[1]);
   assert.equal(fixture.purchases.length,0);
   assert.ok(host.textContent.includes(message));assert.equal(fixture.savedReview,undefined);
   assert.equal(button(restore).disabled,false);
  }
  delete fixture.quoteError;fixture.outcome='cancelled';
  await click(button(es?'Anual':'Yearly'));await click(buyButtons()[0]);
  assert.deepEqual(fixture.purchases,['com.rfgforge.solapath.plus.annual']);
 }));
 test(language+' leaving Membership during the price check cannot open checkout on return',()=>screen(async()=>{
  let resolve;fixture.quoteWait=new Promise(done=>{resolve=done});
  await click(buyButtons()[0]);
  assert.ok(button(es?'Anual':'Yearly').disabled);
  await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
  await act(async()=>resolve());
  assert.equal(fixture.purchases.length,0);
  assert.equal(button(restore).disabled,false);
 }));
 test(language+' leaving Membership after price confirmation cancels a queued checkout',()=>screen(async()=>{
  let resolve;fixture.queueWait=new Promise(done=>{resolve=done});
  await click(buyButtons()[1]);
  assert.ok(fixture.quoteId);
  await act(async()=>document.dispatchEvent(new window.Event('visibilitychange')));
  await act(async()=>resolve());
  assert.equal(fixture.purchases.length,0);
  assert.equal(button(restore).disabled,false);
  assert.match(host.textContent,es?/No pudimos confirmar el precio/:/Could not confirm the Apple price/);
 }));
 test(language+' checkout controls identify the offer, interval and current terms by plan',()=>screen(async()=>{
  fixture.trial=true;
  fixture.periods=1;
  await click(button(refresh));
  for(const annual of [false,true]){
   if(annual)await click(button(es?'Anual':'Yearly'));
   const price=annual?(es?'$49.99 al año, con cobro anual':'$49.99 per year, billed annually'):(es?'$5.99 al mes':'$5.99 per month');
   for(const [i,b] of buyButtons().entries()){
    const plan=i?(es?'Familia':'Family'):'Personal Plus';
    assert.equal(b.getAttribute('aria-label'),b.textContent+', '+plan+', '+price);
    const id=b.getAttribute('aria-describedby');
    const matches=[...host.querySelectorAll('[id]')].filter(el=>el.id===id);
    assert.equal(matches.length,1);
    assert.equal(matches[0].closest('section'),b.closest('section'));
    assert.equal(matches[0].textContent.includes(es?'7 días gratis':'7 days free'),i===1);
   }
  }
  fixture.billing={...fixture.billing,checkoutEnabled:false};
  await click(button(refresh));
  for(const b of buyButtons()){
   assert.ok(b.disabled);
   assert.ok(b.getAttribute('aria-label').startsWith(es?'Compras nuevas en pausa':'New purchases paused'));
   assert.doesNotMatch(b.closest('section').textContent,/7 days free|7 días gratis/);
  }
  assert.deepEqual(fixture.purchases,[]);
 }));
 test(language+' paid introductory installments, single payment, ineligibility and paused checkout',()=>screen(async()=>{
  fixture.paid={introPrice:'2,49 €',introMode:'payAsYouGo',introUnit:'month',introValue:1,introPeriodCount:3,
   eligibleForIntro:true,introOfferPresent:true,introOfferIsFreeTrial:false};
  await click(button(refresh));
  const details=()=>document.getElementById(buyButtons()[1].getAttribute('aria-describedby')).textContent;
  assert.ok(details().includes(es?'3 pagos de 2,49 €, uno cada mes. Después, $5.99 al mes':'3 payments of 2,49 €, one every month. Then $5.99 per month'));
  await click(button(es?'Anual':'Yearly'));
  fixture.paid={...fixture.paid,introValue:3,introMode:'payUpFront',introPeriodCount:1};
  await click(button(refresh));
  assert.ok(details().includes(es?'2,49 € en total por 3 meses. Después, $49.99 al año':'2,49 € total for 3 months. Then $49.99 per year'));
  assert.doesNotMatch(details(),/free|gratis|5\.99/);
  fixture.paid.eligibleForIntro=false;
  await click(button(refresh));
  assert.ok(!host.textContent.includes('2,49 €'));
  fixture.paid.eligibleForIntro=true;
  fixture.billing={...fixture.billing,checkoutEnabled:false};
  await click(button(refresh));
  assert.ok(!host.textContent.includes('2,49 €'));
  assert.deepEqual(fixture.purchases,[]);
 }));
 test(language+' a different verified Family trial follows the offer, eligibility and billing interval',()=>screen(async()=>{
  fixture.paid={eligibleForIntro:true,introOfferPresent:true,introOfferIsFreeTrial:true,trialUnit:'month',trialValue:1,trialPeriodCount:1};
  await click(button(refresh));
  const details=()=>document.getElementById(buyButtons()[1].getAttribute('aria-describedby')).textContent;
  assert.ok(details().includes(es?'1 mes gratis. Después, $5.99 al mes':'1 month free, then $5.99 per month'));
  assert.doesNotMatch(details(),/7 days|7 días/);
  fixture.paid.trialValue=3;
  await click(button(es?'Anual':'Yearly'));
  await click(button(refresh));
  assert.ok(details().includes(es?'3 meses gratis. Después, $49.99 al año':'3 months free, then $49.99 per year'));
  fixture.paid.eligibleForIntro=false;
  await click(button(refresh));
  assert.doesNotMatch(details(),/gratis|free/);
  fixture.paid.eligibleForIntro=true;
  fixture.paid.trialPeriodCount=2;
  await click(button(refresh));
  assert.doesNotMatch(details(),/gratis|free/);
  fixture.paid.trialPeriodCount=1;
  fixture.billing={...fixture.billing,checkoutEnabled:false};
  await click(button(refresh));
  assert.doesNotMatch(details(),/gratis|free/);
  assert.deepEqual(fixture.purchases,[]);
 }));
 test(language+' Family trial follows the selected StoreKit price and interval only for eligible checkout',()=>screen(async()=>{
  const offer=es?'7 días gratis':'7 days free';
  assert.ok(!host.textContent.includes(offer));
  assert.doesNotMatch(host.textContent,/two adults|dos adultos/i);
  fixture.trial=true;
  await click(button(refresh));
  assert.ok(!host.textContent.includes(offer));
  fixture.periods=1;
  await click(button(refresh));
  const cards=buyButtons().map(b=>b.closest('section'));
  assert.ok(!cards[0].textContent.includes(offer));
  assert.ok(cards[1].textContent.includes(es?'7 días gratis. Después, $5.99 al mes':'7 days free, then $5.99 per month'));
  await click(button(es?'Anual':'Yearly'));
  assert.ok(cards[1].textContent.includes(es?'7 días gratis. Después, $49.99 al año':'7 days free, then $49.99 per year'));
  assert.ok(!host.textContent.includes('$5.99'));
  fixture.billing={...fixture.billing,checkoutEnabled:false};
  await click(button(refresh));
  assert.ok(!host.textContent.includes(offer));
  await locked();
  fixture.billing={enabled:false};
  await click(button(refresh));
  assert.ok(!host.textContent.includes(offer));
  assert.deepEqual(fixture.purchases,[]);
 }));
 for(const outcome of ['pending','error','verified']){
  test(language+' '+outcome+' cannot start another checkout or claim Family while Plus is active',()=>screen(async()=>{
   fixture.outcome=outcome;
   await click(buyButtons()[1]);
   assert.deepEqual(fixture.purchases,['com.rfgforge.solapath.family.monthly']);
   assert.match(host.textContent,es?/Plan de pago verificado: Personal Plus/:/Verified paid plan: Personal Plus/);
   assert.doesNotMatch(host.textContent,/Subscription verified|Suscripción verificada|private fixture/);
   if(outcome==='pending')assert.match(host.textContent,es?/procesando/:/processing/);
   if(outcome==='verified')assert.match(host.textContent,es?/Recibo verificado/:/Receipt verified/);
   await locked();await click(button(es?'Anual':'Yearly'));await locked();
   fixture.recoveryResult={verified:1,unresolved:0};await click(button(check));await locked();
   fixture.recoveryResult={verified:0,unresolved:0};await click(button(restore));await locked();
   assert.equal(fixture.purchases.length,1);assert.equal(fixture.checks,1);assert.equal(fixture.restores,1);
   fixture.billing={...fixture.billing,plan:'family'};
   await click(button(refresh));
   assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
   assert.doesNotMatch(host.textContent,/still processing|todavía está procesando|No vuelvas a comprar|Do not buy again/);
   assert.equal(buyButtons()[0].disabled,false);
   assert.equal(fixture.purchases.length,1);
  }));
 }
 test(language+' cancelled checkout leaves a new choice available',()=>screen(async()=>{
  fixture.outcome='cancelled';await click(buyButtons()[1]);
  assert.match(host.textContent,es?/Compra cancelada/:/Purchase cancelled/);
  assert.equal(buyButtons()[0].disabled,false);assert.equal(fixture.purchases.length,1);
 }));
 test(language+' partial or failed receipt checks keep recovery available without duplicate checkout',()=>screen(async()=>{
  fixture.recoveryResult={verified:1,unresolved:1};await click(button(check));await locked();
  fixture.checkFails=true;await click(button(check));await locked();
  fixture.checkFails=false;fixture.recoveryResult={verified:1,unresolved:0};
  await click(button(check));assert.equal(buyButtons()[0].disabled,false);
  assert.equal(fixture.purchases.length,0);
 }));
 test(language+' status outage is distinct from a disabled release and recovers without a sheet',()=>screen(async()=>{
  fixture.billing={enabled:false,unavailable:true};await click(button(refresh));
  assert.doesNotMatch(host.textContent,/Subscriptions coming soon|Suscripciones próximamente|Upcoming plans|Próximos planes|Verified paid plan|Plan de pago verificado/);
  assert.match(host.textContent,es?/No pudimos consultar tu plan/:/We couldn’t check your plan/);
  assert.equal(buyButtons().length,2);assert.ok(buyButtons().every(b=>b.disabled));
  fixture.billing={enabled:true,checkoutEnabled:false,plan:'family'};
  await click(button(refresh));await locked();assert.equal(fixture.purchases.length,0);
 }));
 test(language+' pending annual change cannot be cleared by the current monthly receipt',()=>screen(async()=>{
  fixture.outcome='pending';await click(button(es?'Anual':'Yearly'));await click(buyButtons()[0]);
  assert.deepEqual(fixture.purchases,['com.rfgforge.solapath.plus.annual']);
  fixture.recoveryResult={verified:1,unresolved:0};await click(button(check));await locked();
  assert.match(host.textContent,es?/procesando/:/processing/);
  assert.doesNotMatch(host.textContent,/Your plan has changed|Tu plan ha cambiado/);
  assert.equal(fixture.purchases.length,1);
 }));
 test(language+' a confirmed downgrade respects a simultaneous checkout pause',()=>screen(async()=>{
  fixture.billing={...fixture.billing,plan:'family'};await click(button(refresh));
  fixture.outcome='verified';await click(buyButtons()[0]);await locked();
  assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
  fixture.billing={...fixture.billing,checkoutEnabled:false,plan:'personal_plus'};
  await click(button(refresh));await locked();
  assert.match(host.textContent,es?/Plan de pago verificado: Personal Plus/:/Verified paid plan: Personal Plus/);
  assert.match(host.textContent,es?/Compras nuevas en pausa/:/New purchases paused/);
  assert.doesNotMatch(host.textContent,/scheduled plan change|cambio de plan programado/);
  assert.equal(fixture.purchases.length,1);
 }));
 test(language+' an outage during a pending change cannot reset checkout protection',()=>screen(async()=>{
  fixture.outcome='pending';await click(buyButtons()[1]);
  fixture.billing={enabled:false,unavailable:true};await click(button(refresh));
  assert.ok(buyButtons().every(b=>b.disabled));
  fixture.billing={enabled:true,checkoutEnabled:true,plan:'personal_plus'};await click(button(refresh));
  await locked();assert.equal(fixture.purchases.length,1);
 }));
 const manage=es?'Administrar suscripciones de Apple':'Manage Apple subscriptions';
 const show=es?'Revisar este recordatorio':'Review this reminder';
 const keep=es?'Conservar recordatorio':'Keep reminder';
 const clear=es?'Confirmé que no hay nada pendiente. Borrar recordatorio':'I confirmed nothing is pending. Clear reminder';
 const pending={id:'existing',target:'family',changingTier:true,outcome:'pending'};
 test(language+' restored review requires clean receipts, Apple management and deliberate confirmation',()=>screen(async()=>{
  fixture.savedReview=pending;await click(button(refresh));await locked();
  await click(button(manage));assert.equal(button(show),undefined);
  fixture.checkFails=true;await click(button(check));await click(button(manage));assert.equal(button(show),undefined);
  fixture.checkFails=false;fixture.recoveryResult={verified:1,unresolved:1};
  await click(button(check));await click(button(manage));assert.equal(button(show),undefined);
  fixture.recoveryResult={verified:0,unresolved:0};await click(button(check));
  assert.equal(button(show),undefined);await click(button(manage));
  assert.equal(button(clear),undefined);await click(button(show));await click(button(keep));
  assert.equal(button(clear),undefined);await locked();
  await click(button(show));await click(button(clear));
  assert.equal(fixture.savedReview,undefined);assert.equal(buyButtons()[0].disabled,false);
  assert.equal(fixture.purchases.length,0);assert.equal(fixture.restores,0);
  assert.match(host.textContent,es?/Tu suscripción sigue igual/:/Your subscription is unchanged/);
 }));
 test(language+' an older confirmation cannot clear a replacement or a record that failed to delete',()=>screen(async()=>{
  fixture.savedReview=pending;await click(button(refresh));await click(button(check));await click(button(manage));
  await click(button(show));fixture.clearFails=true;await click(button(clear));
  await locked();assert.equal(button(clear),undefined);
  fixture.clearFails=false;await click(button(check));await click(button(manage));await click(button(show));
  fixture.savedReview={...pending,id:'replacement'};await click(button(clear));
  assert.equal(fixture.savedReview.id,'replacement');assert.equal(button(show),undefined);
  await locked();assert.equal(fixture.purchases.length,0);
 }));
 test(language+' storage failure keeps the current plan and recovery controls',()=>screen(async()=>{
  fixture.billing={...fixture.billing,reviewUnavailable:true};
  await click(button(refresh));await locked();
  assert.match(host.textContent,es?/No pudimos leer el recordatorio/:/couldn’t read your purchase reminder/);
  assert.match(host.textContent,/Personal Plus/);assert.equal(button(show),undefined);
 }));
 test(language+' a recovery signal reloads the server plan and ignores event content',async()=>{
  await screen(async()=>{
   fixture.savedReview=pending;await click(button(refresh));await locked();
   await act(async()=>fixture.update({plan:'family'}));
   assert.match(host.textContent,es?/Plan de pago verificado: Personal Plus/:/Verified paid plan: Personal Plus/);
   await locked();
   fixture.billing={...fixture.billing,plan:'family',checkoutEnabled:false};
   await act(async()=>fixture.update());
   assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
   assert.equal(fixture.savedReview,undefined);await locked();
   assert.equal(fixture.purchases.length+fixture.restores+fixture.checks,0);
  });
  assert.equal(fixture.update,undefined);
 });

 for(const state of ['unfinished','unavailable'])test(language+' '+state+' keeps the plan and receipt controls while preventing a duplicate purchase',()=>screen(async()=>{
  fixture.billing={...fixture.billing,receiptCheck:state};
  await act(async()=>fixture.update());
  assert.match(host.textContent,es?/Plan de pago verificado: Personal Plus/:/Verified paid plan: Personal Plus/);
  assert.match(host.textContent,state==='unfinished'?(es?/compra sin verificar/:/unverified purchase/):(es?/consultar las compras de Apple/:/check Apple purchases/));
  await locked();
  assert.equal(fixture.purchases.length,0);
  delete fixture.billing.receiptCheck;
  await click(button(check));
  assert.equal(fixture.checks,1);assert.equal(fixture.restores,0);assert.equal(buyButtons()[0].disabled,false);
  assert.doesNotMatch(host.textContent,/unverified purchase|compra sin verificar|consultar las compras de Apple|check Apple purchases/);
 }));
 test(language+' distinguishes a native checkout interruption from a payment or cancellation',()=>screen(async()=>{
  fixture.outcome='interrupted';
  await click(buyButtons()[1]);
  assert.match(host.textContent,es?/No se inició la compra/:/Checkout did not open/);
  assert.doesNotMatch(host.textContent,/Recibo verificado|Receipt verified|Compra cancelada|Purchase cancelled/);
  assert.equal(fixture.savedReview,undefined);
  assert.equal(fixture.restores+fixture.checks,0);
 }));
 // Advance only the visible Membership status timer. React and catalog
 // timeout handling keep their own clocks.
 const visibleScreen=async run=>{
  const start=window.setTimeout,clear=window.clearTimeout;
  const jobs=new Map();let handle=80000;
  window.setTimeout=(fn,ms,...args)=>{
   if(ms!==60000)return start.call(window,fn,ms,...args);
   jobs.set(++handle,fn);return handle;
  };
  window.clearTimeout=id=>{if(!jobs.delete(id))clear.call(window,id)};
  const visible=value=>{
   Object.defineProperty(document,'visibilityState',{configurable:true,value:value?'visible':'hidden'});
   document.dispatchEvent(new window.Event('visibilitychange'));
  };
  const tick=async()=>{
   assert.equal(jobs.size,1);
   const [[id,fn]]=jobs;jobs.delete(id);
   await act(async()=>{void fn()});
  };
  try{
   visible(true);
   await screen(()=>run({tick,visible,jobs}));
   assert.equal(jobs.size,0);
  }finally{
   delete document.visibilityState;
   window.setTimeout=start;window.clearTimeout=clear;
  }
 };
 test(language+' on-screen expiration and recovery update plan and pause without an Apple event or price reload',()=>visibleScreen(async({tick})=>{
  const catalogs=fixture.catalogs,calls=fixture.statusCalls;
  fixture.billing={enabled:true,checkoutEnabled:false,plan:'free'};
  await tick();await locked();
  assert.match(host.textContent,es?/Plan de pago verificado: Gratis/:/Verified paid plan: Free/);
  fixture.billing={...fixture.billing,plan:'family'};
  await tick();await locked();
  assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
  assert.equal(fixture.catalogs,catalogs);assert.equal(fixture.statusCalls,calls+2);
  assert.equal(fixture.purchases.length+fixture.checks+fixture.restores,0);
 }));
 test(language+' hidden and deliberately disabled screens stop polling; transient unavailability recovers',()=>visibleScreen(async({tick,visible,jobs})=>{
  const calls=fixture.statusCalls;
  await act(async()=>visible(false));assert.equal(jobs.size,0);assert.equal(fixture.statusCalls,calls);
  await act(async()=>visible(true));assert.equal(jobs.size,1);
  fixture.billing={enabled:false,unavailable:true};await tick();
  assert.equal(jobs.size,1);assert.ok(buyButtons().every(b=>b.disabled));
  assert.doesNotMatch(host.textContent,/Verified paid plan:|Plan de pago verificado:/);
  const failedCalls=fixture.statusCalls;
  await act(async()=>visible(false));assert.equal(jobs.size,0);assert.equal(fixture.statusCalls,failedCalls);
  await act(async()=>visible(true));assert.equal(jobs.size,1);
  fixture.billing={enabled:true,checkoutEnabled:true,plan:'family'};await tick();
  assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
  assert.equal(jobs.size,1);assert.equal(fixture.purchases.length+fixture.checks+fixture.restores,0);
  fixture.billing={enabled:false};await tick();
  assert.equal(jobs.size,0);assert.ok(buyButtons().every(b=>b.disabled));
 }));
 test(language+' a slow scheduled response cannot replace a newer manual refresh',()=>visibleScreen(async({tick,jobs})=>{
  let deliver;fixture.delayedStatus=new Promise(resolve=>{deliver=resolve});
  await tick();assert.equal(jobs.size,0);
  delete fixture.delayedStatus;
  fixture.billing={enabled:true,plan:'family',checkoutEnabled:false};
  await click(button(refresh));
  await act(async()=>deliver({enabled:true,plan:'free',checkoutEnabled:true}));
  await locked();assert.equal(jobs.size,1);
  assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
 }));
 test(language+' scheduled checks preserve a pending change until the service confirms the new tier',()=>visibleScreen(async({tick})=>{
  fixture.outcome='pending';await click(buyButtons()[1]);await locked();
  await tick();await locked();assert.ok(fixture.savedReview);
  fixture.billing={...fixture.billing,plan:'family'};
  await tick();assert.equal(fixture.savedReview,undefined);
  assert.equal(buyButtons()[0].disabled,false);assert.equal(fixture.purchases.length,1);
 }));
 test(language+' hide and return discards an earlier pending plan response',()=>visibleScreen(async({tick,visible,jobs})=>{
  let deliver;fixture.delayedStatus=new Promise(resolve=>{deliver=resolve});
  await tick();
  await act(async()=>visible(false));
  await act(async()=>visible(true));
  delete fixture.delayedStatus;
  fixture.billing={enabled:true,plan:'family',checkoutEnabled:false};
  await tick();
  await act(async()=>deliver({enabled:true,plan:'free',checkoutEnabled:true}));
  await locked();assert.equal(jobs.size,1);
  assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
 }));
 test(language+' removes an outdated pause warning as soon as checkout resumes',()=>visibleScreen(async({tick})=>{
  fixture.outcome='paused';
  await click(buyButtons()[1]);await locked();
  assert.match(host.textContent,es?/Compras nuevas en pausa/:/New purchases paused/);
  fixture.billing={...fixture.billing,checkoutEnabled:true};
  await tick();
  assert.doesNotMatch(host.textContent,/Las compras nuevas están en pausa|New purchases are paused/);
  assert.equal(buyButtons()[0].disabled,false);assert.equal(fixture.purchases.length,1);
 }));
}

// Run the real Membership component, recovery listener and billing client
// together. Only the platform, network and device storage are simulated.
async function recoveryScreen(){
 const adapters={
  ...fixtures,
  '@/lib/secureStorage':`export const checkoutStorage={read:async()=>null,write:async()=>{throw Error('unexpected reminder')}};`,
  '@/lib/supabase':`const f=globalThis.__recoveryUI;
   export const supabase={
    rpc:()=>({abortSignal:async()=>({data:{owner:false,translation:false,subscription:false}})}),
    auth:{getSession:async()=>({data:{session:{user:{id:f.account},access_token:'fixture'}}})},
    functions:{invoke:async(name,{body})=>{
     if(name!=='apple-subscription-production')throw Error('unexpected route');
     if(body.action==='status')return {data:{status:'available',plan:f.plan,dailyAsk:{free:1,personal_plus:17,family:29},checkoutEnabled:f.open}};
     if(body.action!=='claim'||body.signedTransaction!=='receipt.test.signature')throw Error('unexpected proof');
     f.claims++;
     if(!f.connected)return {error:Error('offline')};
     f.plan='family';
     return {data:{status:'already_bound',transactionId:'123',environment:'Production'}};
    }}
   }`,
  '@capacitor/core':`const f=globalThis.__recoveryUI;
   export const Capacitor={getPlatform:()=> 'ios'};
   export const registerPlugin=()=>({
    productionCheckoutStatus:async()=>({enabled:true}),
    addListener:async(name,cb)=>{f.signal=cb;return {remove:async()=>{delete f.signal}}},
    productionUnfinished:async({accountToken})=>{
     if(accountToken!==f.account)throw Error('wrong account');
     return {transactions:f.waiting?[{transactionId:'123',signedTransaction:'receipt.test.signature'}]:[]};
    },
    productionPurchase:async()=>{f.sheets++;throw Error('unexpected sheet')},
    productionRestore:async()=>{f.syncs++;throw Error('unexpected sync')},
    productionFinish:async({accountToken,transactionId})=>{
     if(accountToken!==f.account||transactionId!=='123')throw Error('wrong transaction');
     f.finishes++;f.waiting=false;return {status:'finished',transactionId};
    }
   });`
 };
 delete adapters['@/lib/customerAppleSubscriptions'];
 const built=await build({
  alias:{'@/lib/customerAppleSubscriptions':'./src/lib/customerAppleSubscriptions.ts'},
  stdin:{contents:"export {default as Page} from './src/screens/MembershipScreen';export {watchCustomerRecovery} from './src/lib/customerAppleSubscriptions';",resolveDir:process.cwd()},
  bundle:true,write:false,format:'esm',platform:'node',define:{'import.meta.env.MODE':'"production"'},
  mainFields:['module','main'],jsx:'automatic',plugins:[{name:'device',setup(b){
   b.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
   b.onResolve({filter:/^(@\/|@capacitor\/)/},a=>adapters[a.path]?{path:a.path,namespace:'device'}:undefined);
   b.onLoad({filter:/.*/,namespace:'device'},a=>({contents:adapters[a.path],loader:'js'}));
  }}]
 });
 return import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64')+'#'+Math.random());
}
for(const language of ['en','es'])test(language+' real client and screen reconnect after an unfinished receipt arrived between render and tap',async()=>{
 const original=fixture.language,es=language==='es';
 fixture.language=language;
 const f=globalThis.__recoveryUI={account:'bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',plan:'free',open:true,waiting:false,connected:false,claims:0,finishes:0,sheets:0,syncs:0};
 Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
 const root=createRoot(host);
 const buys=()=>[...host.querySelectorAll('section button')].filter(b=>b.closest('section').querySelector('h3'));
 const waitForScan=async ready=>{
  for(let n=0;n<40&&!ready();n++)await act(async()=>new Promise(r=>setTimeout(r,25)));
  assert.ok(ready());
 };
 let stop;
 try{
  const {Page,watchCustomerRecovery}=await recoveryScreen();
  await act(async()=>root.render(createElement(Page,{onBack:()=>{}})));
  await waitForScan(()=>buys()[0]?.disabled===false);
  f.waiting=true;
  await act(async()=>buys()[0].click());
  await waitForScan(()=>/compra sin verificar|unverified purchase/.test(host.textContent));
  assert.ok(buys().every(b=>b.disabled));
  assert.match(host.textContent,es?/compra sin verificar/:/unverified purchase/);
  stop=watchCustomerRecovery(f.account);
  await waitForScan(()=>f.claims===1);
  assert.equal(f.finishes,0);assert.equal(f.waiting,true);
  assert.ok(buys().every(b=>b.disabled));
  f.open=false;f.connected=true;
  window.dispatchEvent(new window.Event('online'));
  await waitForScan(()=>f.finishes===1 && /Plan de pago verificado: Familia|Verified paid plan: Family/.test(host.textContent));
  assert.equal(f.claims,2);assert.equal(f.syncs+f.sheets,0);
  assert.match(host.textContent,es?/Plan de pago verificado: Familia/:/Verified paid plan: Family/);
  assert.doesNotMatch(host.textContent,/compra sin verificar|unverified purchase|Check receipts before trying again|Verifica los recibos antes de volver a intentarlo/);
  assert.ok(buys().every(b=>b.disabled));
  assert.equal(button(es?'Restaurar compras':'Restore purchases').disabled,false);
 }finally{
  stop?.();await act(async()=>root.unmount());delete document.visibilityState;
  delete globalThis.__recoveryUI;fixture.language=original;
 }
});

// Exercise the real application auth listener, routing and sign-out handler.
// Keep other screens and platform services out of this account-boundary test.
async function signOutApp(f){
 globalThis.__signOutUI=f;
 const built=await build({entryPoints:['src/App.tsx'],bundle:true,write:false,format:'esm',platform:'node',
  jsx:'automatic',define:{'import.meta.env':'{"DEV":false,"MODE":"production"}'},
  plugins:[{name:'sign-out',setup(b){
   b.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
   b.onResolve({filter:/^@\/lib\/sameLogin$/},()=>({path:pathToFileURL(process.cwd()+'/src/lib/sameLogin.ts').pathname}));
   b.onResolve({filter:/^@\//},a=>({path:a.path,namespace:'screen'}));
   b.onLoad({filter:/.*/,namespace:'screen'},({path})=>{
    const names={
     '@/components/OfflineReadingBoundary':'({renderApp})=>renderApp(()=>{})',
     '@/screens/OfflineBibleScreen':'({onReturnToApp})=><button onClick={onReturnToApp}>Return</button>',
     '@/components/SplashScreen':'({onComplete})=><button onClick={onComplete}>Start</button>',
     '@/components/WelcomeScreen':"()=> 'Welcome'",
     '@/components/Onboarding':"({onSignOut,account})=><button onClick={onSignOut}>{account.id}</button>",
     '@/components/ErrorBoundary':'({children})=>children'
    };
    return {loader:'jsx',contents:`
     const f=globalThis.__signOutUI, noop=()=>{};
     export default ${names[path]??'()=>null'};
     export const regularAccountExport={},supabase=f.client,LanguageProvider=({children})=>children,useLanguage=()=>({language:f.language,setLanguage:noop}),
      useSermonRecording=()=>({recorder:{setOwner:noop}}),OPEN_SERMON_RECORDER_EVENT='record',
      useActivityUnread=()=>({counts:{},refresh:noop}),useOnboardingReminders=noop,useOwnerLibraryAccess=noop,
      startInviteLinkListener=noop,loadInviteRoute=()=>null,clearPendingInvite=noop,
      clearSignInLanguage=noop,requestedSignInLanguage=noop,startPushRuntime=async()=>noop,refreshPushState=async()=>{},
      releasePushForSignOut=async()=>{f.push++},releaseOnboardingRemindersForSignOut=async()=>f.wait,
      cancelOnboardingReminderWork=noop,watchAudioCleanup=noop,sweepUserDrafts=noop,resumeDeletedSession=async()=>f.resume?.()??'ready',watchCustomerRecovery=id=>{
       f.seen?.push(id);f.watching=id;return ()=>{f.watching=null}
      },parsePassageReference=noop,isDevOverlayType=()=>false,finishSetup=noop,PendingProfileRemoval=class extends Error {},PURPOSE_FILM_SOURCES={},
      loadCircleForActivity=noop,resolveActivityDestination=noop,fetchActivityById=noop,markActivityRead=noop;
    `};
   });
  }}]});
 return (await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64')+'#'+Math.random())).default;
}
for(const language of ['en','es'])for(const mode of ['network','storage','unchanged','switch']){
 test(language+' application sign-out protects the next account after '+mode,async()=>{
  const f={language,session:{user:{id:'member-A'},access_token:'fixture-a'},calls:0,push:0,mode};
  f.client={
   from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null})})})}),
   auth:{
    getSession:async()=>({data:{session:f.session}}),
    onAuthStateChange:fn=>{f.change=fn;return {data:{subscription:{unsubscribe:()=>{}}}}},
    signOut:async()=>{
     f.calls++;
     if(f.mode==='network')return {error:Error('private auth detail')};
     if(f.mode==='storage')throw Error('private storage detail');
     if(f.mode!=='unchanged'){f.session=null;f.change('SIGNED_OUT',null)}
     return {error:null};
    }
   }
  };
  const root=createRoot(host);
  const click=async b=>act(async()=>b.click());
  try{
   const App=await signOutApp(f);
   await act(async()=>root.render(createElement(App)));
   await click(button('Start'));
   for(let i=0;i<50&&!button('member-A');i++)await act(async()=>new Promise(resolve=>setTimeout(resolve,5)));
   assert.equal(f.watching,'member-A');
   let resume;f.wait=new Promise(resolve=>{resume=resolve});
   await click(button('member-A'));
   assert.equal(f.watching,null);assert.doesNotMatch(host.textContent,/Welcome|member-A/);
   assert.match(host.textContent,language==='es'?/Cerrando sesión/:/Signing out/);
   if(mode==='switch'){
    f.session={user:{id:'member-B'},access_token:'fixture-b'};
    await act(async()=>f.change('SIGNED_IN',f.session));
    await act(async()=>resume());
    for(let i=0;i<50&&!button('member-B');i++)await act(async()=>new Promise(resolve=>setTimeout(resolve,5)));
    assert.equal(f.calls+f.push,0);assert.equal(f.watching,'member-B');assert.ok(button('member-B'));
    return;
   }
   await act(async()=>resume());
   assert.doesNotMatch(host.textContent,/Welcome|private|member-A/);
   assert.ok(host.querySelector('[role=alert]'));
   await act(async()=>f.change('TOKEN_REFRESHED',f.session));
   assert.equal(f.watching,null);
   await click(button(language==='es'?'Leer la Biblia sin conexión':'Read Bible offline'));
   await click(button('Return'));
   assert.ok(host.querySelector('[role=alert]'));assert.equal(f.watching,null);
   assert.doesNotMatch(host.textContent,/Welcome|member-A/);
   f.mode='ok';
   const retry=button(language==='es'?'Reintentar cerrar sesión':'Try signing out again');
   await act(async()=>{retry.click();retry.click()});
   assert.equal(f.calls,2);assert.equal(host.textContent,'Welcome');
  }finally{await act(async()=>root.unmount());window.localStorage.clear();delete globalThis.__signOutUI}
 });
}

for(const language of ['en','es'])for(const scenario of ['restart','restored-event','switch','completed','killed']){
 test(language+' interrupted sign-out across app restart / '+scenario,async()=>{
  const f={language,session:{user:{id:'member-A'},access_token:'private-auth'},calls:0,push:0,seen:[],reads:0};
  f.client={
   from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>{f.reads++;return {data:null}}})})}),
   auth:{
    getSession:async()=>({data:{session:f.session}}),
    onAuthStateChange:fn=>{f.change=fn;return {data:{subscription:{unsubscribe:()=>{}}}}},
    signOut:async()=>{
     f.calls++;
     if(!f.succeed)return {error:Error('offline')};
     f.session=null;f.change('SIGNED_OUT',null);return {error:null};
    }
   }
  };
  const storage=window.localStorage;
  storage.clear();storage.setItem('unrelated','untouched');
  let root,release;
  const click=async b=>act(async()=>b.click());
  async function mount(){
   const App=await signOutApp(f);
   root=createRoot(host);
   await act(async()=>root.render(createElement(App)));
   if(button('Start'))await click(button('Start'));
   for(let n=0;n<50&&!button('member-A')&&!button('member-B')&&!host.querySelector('[role=alert]')&&!host.textContent.includes('Welcome');n++)
    await act(async()=>new Promise(done=>setTimeout(done,5)));
  }
  try{
   await mount();assert.ok(button('member-A'));
   if(scenario==='killed')f.wait=new Promise(done=>{release=done});
   f.succeed=scenario==='completed';
   await click(button('member-A'));
   if(!f.succeed&&scenario!=='killed')assert.ok(host.querySelector('[role=alert]'));
   await act(async()=>root.unmount());root=null;
   assert.doesNotMatch(JSON.stringify(storage),/member-A|private-auth/);
   f.watching=null;f.seen.length=0;f.reads=0;
   if(scenario==='switch')f.session={user:{id:'member-B'},access_token:'fixture-b'};
   if(scenario==='restored-event')f.session=null;
   const calls=f.calls;
   await mount();
   if(scenario==='restored-event'){
    f.session={user:{id:'member-A'},access_token:'private-auth'};
    await act(async()=>{f.change('INITIAL_SESSION',f.session);await new Promise(done=>setTimeout(done,25))});
   }
   if(scenario==='completed'){
    assert.equal(host.textContent,'Welcome');assert.equal(storage.length,1);
   }else if(scenario==='switch'){
    assert.ok(button('member-B'));assert.equal(f.watching,'member-B');assert.equal(f.calls,calls);
   }else{
    assert.ok(host.querySelector('[role=alert]'));
    assert.equal(f.calls,calls);assert.equal(f.reads,0);assert.deepEqual(f.seen,[]);
    assert.doesNotMatch(host.textContent,/member-A|private-auth|Welcome/);
    f.succeed=true;f.wait=undefined;
    await click(button(language==='es'?'Reintentar cerrar sesión':'Try signing out again'));
    assert.equal(f.calls,calls+1);assert.equal(host.textContent,'Welcome');
    assert.equal(storage.length,1);
   }
   assert.equal(storage.getItem('unrelated'),'untouched');
  }finally{
   if(root)await act(async()=>root.unmount());
   release?.();storage.clear();delete globalThis.__signOutUI;
  }
 });
}

for(const language of ['en','es'])for(const mode of ['retry','throw','pending']){
 test(language+' cleanup gate protects private screens and offline reading / '+mode,async()=>{
  const es=language==='es';
  let release;
  const f={language,reads:0,seen:[],calls:0};
  f.resume=async()=>{
   if(++f.calls>1)return 'ready';
   if(mode==='throw')throw Error('private cleanup detail');
   if(mode==='pending')return new Promise(done=>{release=done});
   return 'retry';
  };
  f.client={auth:{
   getSession:async()=>{f.reads++;return {data:{session:null}}},
   onAuthStateChange:()=>({data:{subscription:{unsubscribe:()=>{}}}})
  }};
  const root=createRoot(host);
  const click=async name=>{assert.ok(button(name),name);await act(async()=>button(name).click())};
  try{
   const App=await signOutApp(f);
   await act(async()=>root.render(createElement(App)));
   assert.equal(f.reads,0);assert.deepEqual(f.seen,[]);
   assert.doesNotMatch(host.textContent,/private cleanup detail|Welcome/);
   if(mode==='pending'){
    assert.ok(host.querySelector('[role=status]'));
    await act(async()=>release('ready'));
   }else{
    assert.ok(host.querySelector('[role=alert]'));
    await click(es?'Leer la Biblia sin conexión':'Read Bible offline');
    await click('Return');
    assert.equal(f.reads,0);assert.equal(f.calls,1);
    await click(es?'Reintentar la limpieza':'Retry cleanup');
    assert.equal(f.calls,2);
   }
   await click('Start');assert.equal(host.textContent,'Welcome');
   assert.equal(f.reads,1);
  }finally{await act(async()=>root.unmount());delete globalThis.__signOutUI}
 });
}

async function deletionScreen(f) {
 globalThis.__deleteUI=f;
 const mocks={
  '@/lib/utils':'export const vibrate=()=>{}',
  '@capacitor/browser':"export const Browser={open:async({url})=>{f.links.push(url);throw Error('private detail')}}",
  '@/lib/productionEngine':`
   export async function deleteAccount(id){f.deletes.push(id);return f.result}
   export async function finishDeletedSession(id){f.local.push(id);return f.exit}
  `,
 };
 const bundle=await build({entryPoints:['src/screens/AccountDeletionScreen.tsx'],bundle:true,write:false,format:'esm',
  platform:'node',mainFields:['module','main'],jsx:'automatic',plugins:[{name:'delete-ui',setup(b){
   b.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
   b.onResolve({filter:/^@/},a=>mocks[a.path]?{path:a.path,namespace:'delete'}:undefined);
   b.onLoad({filter:/.*/,namespace:'delete'},a=>({contents:'const f=globalThis.__deleteUI;'+mocks[a.path]}));
  }}]});
 return (await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random())).default;
}
for(const language of ['en','es'])for(const mode of ['retry','unknown','auth','device','cancel']){
 test(language+' account deletion screen requires fresh confirmation and separates local retry / '+mode,async()=>{
  const es=language==='es',f={deletes:[],local:[],links:[],backs:0,exit:'retry'};
  const root=createRoot(host);
  const click=async label=>{const b=[...host.querySelectorAll("button")].find(item=>item.textContent.trim()===label);assert.ok(b,label);await act(async()=>b.click())};
  const type=async value=>act(async()=>{
   const field=host.querySelector('input');
   Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(field,value);
   field.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  try{
   const Screen=await deletionScreen(f);
   await act(async()=>root.render(createElement(Screen,{userId:'account-a',language,onBack:()=>f.backs++})));
   await click(es?'Administrar suscripciones de Apple':'Manage Apple subscriptions');
   assert.deepEqual(f.links,['https://apps.apple.com/account/subscriptions']);
   assert.ok(host.querySelector('[role=alert]'));assert.doesNotMatch(host.textContent,/private detail/);
   const next=es?'Entiendo, continuar':'I Understand, Continue';
   const action=es?'Eliminar mi cuenta':'Delete My Account';
   await click(next);
   await type(es?'DELETE':'ELIMINAR');assert.ok(button(action).disabled);
   await type(es?'ELIMINAR':'DELETE');assert.ok(!button(action).disabled);
   if(mode==='cancel'){
    await click(es?'Cancelar':'Cancel');await click(next);
    assert.equal(host.querySelector('input').value,'');assert.ok(button(action).disabled);
    assert.deepEqual(f.deletes,[]);return;
   }
   let release;f.result=new Promise(done=>{release=done});
   const submit=button(action);
   await act(async()=>{submit.click();submit.click()});
   assert.equal(f.deletes.length,1);assert.ok(host.querySelector('input').disabled);
   await act(async()=>release(mode==='retry'?{ok:true}:{ok:false,step:mode}));
   assert.deepEqual(f.deletes,['account-a']);assert.ok(host.querySelector('[role=alert]'));
   if(mode==='retry'){
    assert.deepEqual(f.local,['account-a']);assert.equal(host.querySelector('input'),null);
    assert.match(host.textContent,es?/no enviará otra solicitud/:/won’t send another deletion request/);
    f.exit='changed';
    await click(es?'Reintentar la limpieza del dispositivo':'Retry device cleanup');
    assert.equal(f.backs,1);assert.deepEqual(f.local,['account-a','account-a']);
    assert.equal(f.deletes.length,1);
   }else{
    assert.equal(host.querySelector('input').value,'');assert.ok(button(action).disabled);
    assert.equal(f.local.length,0);assert.equal(f.backs,0);
    assert.doesNotMatch(host.textContent,/Account deleted|Cuenta eliminada/);
   }
  }finally{await act(async()=>root.unmount());delete globalThis.__deleteUI}
 });
}

for(const es of [false,true])test('shared Ask is explained only while confirmed, without changing checkout '+(es?'es':'en'),async()=>{
 const day=new Date().toISOString().slice(0,10);
 const balance={day,limit:17,remaining:0};
 fixture.language=es?'es':'en';fixture.access={owner:false,subscription:false,translation:false};fixture.error=false;
 fixture.billing={enabled:true,checkoutEnabled:false,plan:'free',askAllowance:{...balance,viaFamily:true}};
 const root=createRoot(host),buys=fixture.purchases.length;
 const redundant=es?/no necesitas otra compra/:/don’t need a separate purchase/;
 const shared=es?/Un plan Familia compartido/:/A shared Family plan/;
 const reload=()=>act(async()=>button(es?'Actualizar detalles de los planes':'Refresh plan details').click());
 try{
  await act(async()=>root.render(createElement(Screen,{onBack:()=>{}})));
  assert.match(host.textContent,shared);
  assert.match(host.textContent,redundant);
  assert.match(host.textContent,es?/Quedan 0 de 17/:/0 of 17 requests left/);
  assert.equal(button(es?'Compras nuevas en pausa':'New purchases paused').disabled,true);
  assert.equal(button(es?'Restaurar compras':'Restore purchases').disabled,false);
  for(const askAllowance of [balance,{...balance,viaFamily:true,day:'2000-01-01'},undefined]){
   fixture.billing={enabled:true,checkoutEnabled:false,plan:'free',askAllowance};
   await reload();
   assert.doesNotMatch(host.textContent,shared);
   assert.doesNotMatch(host.textContent,redundant);
  }
  assert.equal(fixture.purchases.length,buys);
 }finally{await act(async()=>root.unmount())}
});
