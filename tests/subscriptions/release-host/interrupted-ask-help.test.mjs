// No Apple or hosted requests. Match both draft languages to customer controls.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const copy=read('../APP-STORE-SUBMISSION-DRAFT.md');
const screen=read('../../../src/screens/MembershipScreen.tsx');
const client=read('../../../src/lib/intelligenceService.ts');

for(const [heading,member,refresh,count,warning,another] of [
 ['My question is in Chat History','Membership','Refresh plan details','Ask and reflections today','may count toward your daily limit','can use another request'],
 ['Veo mi pregunta','Membresía','Actualizar detalles de los planes','Consultas y reflexiones de hoy','podría contar para tu límite diario','puede consumir otra consulta']
]){
 test('interrupted Ask guidance matches Membership / '+member,()=>{
  const lines=copy.split('\n').filter(line=>line.startsWith('**'+heading));
  assert.equal(lines.length,1);
  const [faq]=lines;
  for(const phrase of [member,refresh,count,'00:00 UTC']){
   assert.ok(screen.includes(phrase),phrase);
   assert.ok(faq.includes(phrase),phrase);
  }
  assert.ok(faq.includes(another));
  assert.ok(client.split('\n').some(line=>line.includes(warning)&&line.includes(member)));
  assert.doesNotMatch(faq,/automatic refund|reembolso automático|always free|siempre gratis/i);
 });
}

const familySQL=read('../../../supabase/migrations/20261115193033_build148_shared_family_accounts.sql')
 .split('CREATE OR REPLACE FUNCTION public.delete_account_data(')[1];
for(const [language,heading,successor,alone,chats,access,cancel] of [
 ['English','What happens to our Family household','already a member','no other adult has joined','won’t inherit your private Ask chats','Shared paid access from your purchase ends','cancel it through Apple'],
 ['Spanish','¿Qué pasa con nuestro hogar','ya forma parte del hogar','no se ha unido otro adulto','Ningún otro adulto heredará tus chats privados de Ask','El acceso de pago que compartías con ese adulto termina','cancélala con Apple']
]){
 test('household deletion guidance distinguishes household, chats and billing / '+language,()=>{
  const items=copy.split('\n').filter(l=>l.startsWith('**'+heading));
  assert.equal(items.length,1);
  for(const phrase of [successor,alone,chats,access,cancel])assert.ok(items[0].includes(phrase),phrase);
  assert.match(familySQL,/m\.role = 'ADULT'[\s\S]*IF v_successor IS NULL THEN\s+DELETE FROM public\.family_profiles[\s\S]*SET role = 'OWNER'/);
  assert.match(familySQL,/DELETE FROM public\.ask_messages WHERE user_id = p_user_id;/);
 });
}
