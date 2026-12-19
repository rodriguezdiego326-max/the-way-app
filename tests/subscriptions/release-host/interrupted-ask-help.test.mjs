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
