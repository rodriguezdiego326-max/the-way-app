// Read-only offline comparison. Asset presence cannot establish that a control
// is reachable on an iPhone or that the live storefront still matches.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {reconcile} from '../tests/subscriptions/release-host/us-launch-catalog.mjs';
const read=path=>readFileSync(path,'utf8');
export function verifyProductMap(swift,draft,record){
 const id=record.app.id;
 assert.equal(id,'6803636196');
 assert.equal(record.app.bundleId,'com.rfgforge.solapath');
 assert.equal(record.products.length,4);
 assert.equal(new Set(record.products.map(p=>p.appleId)).size,4);
 assert.equal(record.app.groupId,'22633810');
 assert.ok(swift.includes('info.subscriptionGroupID == "'+record.app.groupId+'"'),'native group mismatch');
 reconcile([],record.products);
 const native=swift.match(/private var productIDs: Set<String> \{[^}]*\}\s*return \[([^\]]+)\]/)?.[1];
 assert.ok(native,'missing regular product set');
 const ids=native.split(',').map(v=>JSON.parse(v.trim()));
 assert.equal(new Set(ids).size,4);
 assert.deepEqual(ids.sort(),record.products.map(p=>p.productId).sort());
 const rows=draft.split('\n').filter(line=>line.startsWith('| [')&&line.includes('appstoreconnect.apple.com'));
 assert.equal(rows.length,4);
 for(const product of record.products){
  const {appleId,productId,duration,level}=product;
  assert.equal(product.appleFamilySharingEnabled,false,'unexpected Apple family sharing');
  const match=productId.match(/^com\.rfgforge\.solapath\.(plus|family)\.(monthly|annual)$/);
  assert.ok(match,'unexpected SKU');
  const monthly=match[2]==='monthly',family=match[1]==='family';
  assert.equal(duration,monthly?'1 month':'1 year');
  assert.equal(level,family?1:2);
  assert.equal(product.url,'https://appstoreconnect.apple.com/apps/'+id+'/distribution/subscriptions/'+appleId);
  const link='['+appleId+']('+product.url+')';
  const en=(monthly?'Monthly':'Yearly')+' → '+(family?'Family':'Personal Plus');
  const es=(monthly?'Mensual':'Anual')+' → '+(family?'Familia':'Personal Plus');
  assert.ok(rows.some(row=>row.startsWith('| '+link+' | '+en+' | '+es+' | ')),productId);
 }
 return ids;
}
export function verifyBundle(js,scope){
 assert.ok(['v3','v9'].includes(scope),'unknown export scope');
 for(const marker of ['https://apps.apple.com/account/subscriptions','https://support.apple.com/118223',
  'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/','https://solapath.app/privacy',
  'Restore purchases','Restaurar compras','Manage Apple subscriptions','Administrar suscripciones de Apple',
  'Memory pages','Páginas de recuerdos','Include context in your question','Incluye el contexto de tu pregunta',
  'quote_unavailable','memory_page_unavailable','apple-subscription-production',
  'Check History before sending again','Revisa el historial antes de volver',
  'Copy it before leaving this chat','Cópiala antes de salir del chat',
  'https://solapath.app/support','Get help with a purchase','Ayuda con una compra',
  'original account ID','identificador de la cuenta original','same email','mismo correo',
  'Help with my Apple subscription','Ayuda con mi suscripción de Apple','https://support.apple.com/billing',
  'A shared Family plan','Un plan Familia compartido',
  'ask_session_unavailable','confirm your session','confirmar tu sesión',
  'ask_settings_changed','ask_settings_unavailable','Memory setting and remaining requests','las consultas disponibles',
  'start_ask_chat_v1','message_unconfirmed','change_unconfirmed','memory-retrieval','solapath_pending_exit_v1','closed_account_v1']){
  assert.ok(js.includes(marker),'missing bundle text or route: '+marker);
 }
 for(const marker of ['export_my_communication_email_history_v1','export_my_billing_records_v1']){
  assert.equal(js.includes(marker),scope==='v9','wrong export scope for '+marker);
 }
 for(const marker of ['apple-subscription-sandbox','internal_diagnostic','Apple subscription testing','Pruebas de suscripción de Apple',
  'apple-staging-family-checkout','com.rfgforge.solapath.staging.family.monthly','staging-membership-plan',
  'Start 90-second expiry test','Sandbox plan:','Request Sandbox refund','apple-customer-sandbox','checkout_cases','checkout-local','excluded-marker','fixtureRights',
  'A local fixture response.','disposable-memory-v1','a17_select_memories']){
  assert.ok(!js.includes(marker),'test code or route: '+marker);
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 assert.equal(process.argv.length,4,'expected standard and extended bundle directories');
 const ids=verifyProductMap(read('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift'),
  read('tests/subscriptions/APP-STORE-SUBMISSION-DRAFT.md'),JSON.parse(read('tests/subscriptions/evidence/APPLE-LAUNCH-READBACK-2026-12-15.json')));
 console.log('PASS',ids.length,'native product IDs, durations, levels, review links and bilingual selections against the recorded catalog');
 for(const [scope,dir] of [['v3',process.argv[2]],['v9',process.argv[3]]]){
  const folder=join(dir,'assets');
  const js=readdirSync(folder).filter(f=>f.endsWith('.js')).map(f=>read(join(folder,f))).join('\n');
  verifyBundle(js,scope);
  console.log('PASS',scope,'bilingual controls, purchase support links, checkout guards and export scope in unsigned assets');
 }
}
