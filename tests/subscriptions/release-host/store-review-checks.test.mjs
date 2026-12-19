// Check draft-to-evidence mapping, never create or certify a review image.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const evidence=JSON.parse(read('evidence/APPLE-LAUNCH-READBACK-2026-12-15.json'));
const draft=read('APP-STORE-SUBMISSION-DRAFT.md');
const rows=start=>draft.split('\n').filter(line=>line.startsWith(start)).map(line=>line.split('|').slice(1,-1).map(s=>s.trim()));
const names=rows('| com.rfgforge.solapath.');
const reviews=rows('| [68');
test('historic group and product links cover each plan and duration exactly once',()=>{
 assert.equal(evidence.app.id,'6803636196');
 assert.equal(evidence.app.groupId,'22633810');
 assert.equal(evidence.products.length,4);
 assert.equal(new Set(evidence.products.map(p=>p.appleId)).size,4);
 assert.equal(names.length,4);
 assert.equal(reviews.length,4);
 for(const index of [1,2])assert.equal(new Set(names.map(row=>row[index])).size,4);
});
for(const plan of ['plus','family'])for(const duration of ['annual','monthly']){
 const key='com.rfgforge.solapath.'+plan+'.'+duration;
 test('draft and signed review instructions match '+key,()=>{
  const matching=evidence.products.filter(p=>p.productId===key);
  assert.equal(matching.length,1);
  const [p]=matching, yearly=duration==='annual',family=plan==='family';
  assert.equal(p.duration,yearly?'1 year':'1 month');
  assert.equal(p.level,family?1:2);
  assert.equal(p.url,'https://appstoreconnect.apple.com/apps/6803636196/distribution/subscriptions/'+p.appleId);
  const [row]=names.filter(r=>r[0]===key);
  const en=family?'Family':'Personal Plus',es=family?'Familia':'Personal Plus';
  assert.equal(row.length,5);
  assert.equal(row[1],en+(yearly?' Yearly':' Monthly'));
  assert.equal(row[2],es+(yearly?' anual':' mensual'));
  for(const field of row.slice(1)){
   assert.ok(field.trim().length>0);
   assert.doesNotMatch(field,/[<>$€£]|unlimited|ilimitad|\btrial\b|gratis/i);
  }
  const [review]=reviews.filter(r=>r[0]==='['+p.appleId+']('+p.url+')');
  assert.equal(review[1],(yearly?'Yearly':'Monthly')+' → '+en);
  assert.equal(review[2],(yearly?'Anual':'Mensual')+' → '+es);
  assert.equal(p.appleFamilySharingEnabled,false);
  assert.ok(p.purchaseChannels.includes('Apple Business')&&p.purchaseChannels.includes('Apple School Manager'));
 });
}

const screen=readFileSync(new URL('../../../src/screens/MembershipScreen.tsx',import.meta.url),'utf8');
for(const labels of [
 ['Check receipts','Restore purchases','Manage Apple subscriptions'],
 ['Verificar recibos','Restaurar compras','Administrar suscripciones de Apple']
]){
 test('reviewer recovery controls are present in Membership / '+labels[0],()=>{
  const section=draft.split('## Draft reviewer instructions')[1].split('**Before pasting the notes**')[0];
  for(const label of labels){
   assert.ok(section.includes(label));
   assert.ok(screen.includes("'"+label+"'"));
  }
 });
}

const deletion=readFileSync(new URL('../../../src/screens/AccountDeletionScreen.tsx',import.meta.url),'utf8');
for(const [label,wait,copy] of [
 ['Refresh plan details','two minutes','either adult’s review expires'],
 ['Actualizar detalles de los planes','dos minutos','cualquiera de los dos adultos']
]){
 test('support steps match membership, deletion delay and adult access / '+label,()=>{
  assert.ok(screen.includes("'"+label+"'")&&draft.includes('**'+label+'**'));
  assert.ok(deletion.includes(wait)&&draft.includes(wait));
  assert.ok(draft.includes(copy));
 });
}

for(const [heading,end,options,retry,pending,local] of [
 ['### English account help','### Ayuda en español','Account options','Retry device cleanup',
  'Confirm deletion again with the same account','won’t send another deletion request'],
 ['### Ayuda en español','### Internal review on the signed build','Opciones de cuenta','Reintentar la limpieza del dispositivo',
  'Vuelve a confirmar la eliminación con la misma cuenta','no enviará otra solicitud de eliminación']
]){
 test('account help separates sign-in removal from device-only cleanup / '+options,()=>{
  const body=draft.split(heading)[1].split(end)[0];
  const paragraphs=body.split(/\n\n/);
  for(const [label,meaning,excluded] of [[options,pending,retry],[retry,local,options]]){
   assert.ok(deletion.includes(label));
   const matching=paragraphs.filter(p=>p.includes('**'+label+'**'));
   assert.equal(matching.length,1);
   assert.ok(matching[0].includes(meaning));
   assert.ok(!matching[0].includes(excluded));
  }
 });
}

const setup=readFileSync(new URL('../../../src/components/Onboarding.tsx',import.meta.url),'utf8');
for(const [button,action] of [
 ['Review account deletion','It does not submit a request.'],
 ['Revisar la eliminación de la cuenta','sin enviar una solicitud.']
]){
 test('pending account recovery in setup / '+button,()=>{
  assert.ok(setup.includes("'"+button+"'"));
  const paragraphs=draft.split(/\n\n/).filter(line=>line.includes('**'+button+'**'));
  assert.equal(paragraphs.length,1);
  assert.ok(paragraphs[0].includes(action));
 });
}
