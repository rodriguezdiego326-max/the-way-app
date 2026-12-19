import {subscriptionHelp} from './subscription-help-fragment.mjs';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';

test('billing support has no fallback mailbox or message payload',()=>{
 for(const value of [undefined,null,'','support','bad@host','help@example.org?body=user',
  'help@example.org#tag','help@example.org\nBcc:another@example.org','a"@example.org','a@example.org,b@example.org']){
  assert.throws(()=>subscriptionHelp(value),/billing contact/);
 }
});
const component=readFileSync(new URL('../../../src/components/SignedOutSubscriptionHelp.tsx',import.meta.url),'utf8');
const mailbox='access@example.invalid';
const html=subscriptionHelp(mailbox);
for(const [lang,labels] of [
 ['en',['Check receipts','Restore purchases','does not cancel','passwords','receipts','private chats']],
 ['es',['Verificar recibos','Restaurar compras','no cancela','contraseñas','recibos','conversaciones privadas']]
]){
 test('signed-out support fragment matches the app and keeps contact separate from deletion / '+lang,()=>{
  const section=html.split('<section lang="'+lang+'"')[1].split('</section>')[0];
  const heading=section.match(/aria-labelledby="([^"]+)"/)[1];
  assert.ok(section.includes('<h2 id="'+heading+'">'));
  for(const label of labels)assert.ok(section.includes(label));
  for(const label of labels.slice(0,2))assert.ok(component.includes(label));
  assert.match(section,lang==='es'?/venció.*nueva invitación.*aceptarla.*no transfiere la compra de Apple/:/expired.*new invitation.*must accept.*does not transfer its Apple purchase/);
  const urls=[...section.matchAll(/href="([^"]+)"/g)].map(m=>new URL(m[1]));
  assert.equal(urls.length,3);
  for(const url of urls.slice(0,2)){
   assert.equal(url.protocol,'https:');
   assert.ok(component.includes("'"+url.href+"'"));
  }
  assert.equal(new Set(urls.map(url=>url.href)).size,3);
  const link=urls[2];
  assert.equal(link.protocol,'mailto:');
  assert.equal(link.pathname,mailbox);
  assert.deepEqual([...link.searchParams],[['subject','SOLAPATH subscription help']]);
  assert.equal(section.split(mailbox).length,3);
  assert.doesNotMatch(section,/delete-data|<script|<form|<iframe|<input|<img|<style/i);
 });
}
