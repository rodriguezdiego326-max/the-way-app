import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync(new URL('membership-pages.draft.html',import.meta.url),'utf8');
const manage='https://apps.apple.com/account/subscriptions';
const site='https://solapath.app/';
test('draft remains a static review without purchase, customer identifiers or an assumed retention period',()=>{
 assert.match(html,/Unpublished copy/);
 assert.match(html,/Add approved retention periods/);
 assert.doesNotMatch(html,/<script|<form|<iframe|<input|<img|mailto:|\$\d|\d+ (days|días)|unlimited|ilimitad/i);
 assert.equal((html.match(/<section /g)||[]).length,6);
});
for(const es of [false,true]){
 const lang=es?'es':'en';
 for(const [page,urls,terms] of [
  ['terms',[manage],es?['primer cobro','todo el año','24 horas','automáticamente']:['first charge','full year','24 hours','automatically']],
  ['privacy',[site+'delete-data'],es?['nueva invitación','fecha de vencimiento','sin darte acceso','límite diario','elegibilidad','conservamos','cuenta original']:['new invitation','end date','without giving you access','daily limit','eligibility','we keep','original account ID']],
  ['deletion',[manage,site+'privacy',site+'support'],es?['no cancela','sin esperar','mismo correo']:['does not cancel','without waiting','same email']]
 ]){
  test(lang+' '+page+' has the expected customer guidance and destinations',()=>{
   const start='<section lang="'+lang+'" id="'+page+'-'+lang+'">';
   const parts=html.split(start);
   assert.equal(parts.length,2);
   const block=parts[1].split('</section>')[0];
   for(const term of terms)assert.ok(block.includes(term),term);
   assert.deepEqual([...block.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),urls);
  });
 }
}
