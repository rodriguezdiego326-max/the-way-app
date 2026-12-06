import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', {url:'https://example.test',pretendToBeVisual:true});
globalThis.window=dom.window; globalThis.document=dom.window.document;
globalThis.HTMLElement=dom.window.HTMLElement;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createRoot}=await import('react-dom/client');
const dir=fs.mkdtempSync('scripts/.reminder-ui-');
await build({ stdin:{contents:`export { default as Card } from './src/components/OnboardingReminderCard.tsx'; export { default as Onboarding } from './src/components/Onboarding.tsx';`,resolveDir:process.cwd()},
 bundle:true,platform:'node',format:'esm',outfile:path.join(dir,'ui.mjs'),external:['react','react/jsx-runtime','lucide-react'],jsx:'automatic',
 plugins:[{name:'onboarding-context',setup(build){
   build.onResolve({filter:/^@\/lib\/(i18n|utils)$/},args=>({path:args.path,namespace:'mock'}));
   build.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:args.path.endsWith('i18n')?`export function useLanguage(){return {language:globalThis.__reminderLanguage||'en',setLanguage:()=>{}}}`:'export function vibrate(){}',loader:'js'}));
 }}],
});
const {Card,Onboarding}=await import(pathToFileURL(path.resolve(dir,'ui.mjs')).href);
after(()=>{fs.rmSync(dir,{recursive:true,force:true});dom.window.close();});
function model(overrides={}){return{supported:true,view:'off',busy:false,enable:()=>{},withdraw:()=>{},retry:()=>{},...overrides};}
async function mounted(element,run){const root=createRoot(document.getElementById('root'));try{await act(async()=>root.render(element));await run(root);}finally{await act(async()=>root.unmount());}}
const text=()=>document.getElementById('root').textContent;
const button=label=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label);

test('English optional card renders off without invoking any action',async()=>{
 let actions=0;
 await mounted(React.createElement(Card,{model:model({enable:()=>actions++}),language:'en'}),async()=>{
  assert.match(text(),/Optional/);assert.match(text(),/continue without enabling/);assert.ok(button('Enable reminders'));assert.equal(actions,0);
  await act(async()=>button('Enable reminders').click());assert.equal(actions,1);
 });
});
test('Spanish title, explanation, status and controls are fully Spanish',async()=>{
 await mounted(React.createElement(Card,{model:model(),language:'es'}),async()=>{
  assert.match(text(),/Recuérdame terminar la configuración/);assert.match(text(),/Opcional/);assert.ok(button('Activar recordatorios'));assert.ok(!text().includes('Enable reminders'));
 });
});
test('on-state withdrawal action and error retry are accessible buttons',async()=>{
 let off=0,retry=0;
 await mounted(React.createElement(Card,{model:model({view:'on',withdraw:()=>off++}),language:'en'}),async root=>{
  assert.ok(!button('Enable reminders'));await act(async()=>button('Turn reminders off').click());assert.equal(off,1);
  await act(async()=>root.render(React.createElement(Card,{model:model({view:'error',retry:()=>retry++}),language:'es'})));
  assert.ok(button('Desactivar recordatorios'));await act(async()=>button('Reintentar').click());assert.equal(retry,1);
  assert.equal(document.querySelector('[role="status"]').getAttribute('aria-live'),'polite');
 });
});
test('busy state blocks duplicate user actions',async()=>{
 let calls=0;
 await mounted(React.createElement(Card,{model:model({busy:true,enable:()=>calls++}),language:'en'}),async()=>{
  const b=button('Enable reminders');assert.equal(b.disabled,true);await act(async()=>b.click());assert.equal(calls,0);
 });
});
test('unsupported platforms and completed accounts have no consent card',async()=>{
 for(const override of [{supported:false},{view:'completed'}])await mounted(React.createElement(Card,{model:model(override),language:'en'}),async()=>assert.equal(text(),''));
});
test('denied permission explains Settings; paused device offers explicit opt-in and withdrawal',async()=>{
 await mounted(React.createElement(Card,{model:model({view:'denied'}),language:'en'}),async root=>{
  assert.match(text(),/iPhone Settings/);
  await act(async()=>root.render(React.createElement(Card,{model:model({view:'paused'}),language:'es'})));
  assert.ok(button('Activar recordatorios'));assert.ok(button('Desactivar recordatorios'));assert.match(text(),/Ajustes/);
 });
});
test('card appears only on name step; reminder failure never disables Continue',async()=>{
 let calls=0;
 await mounted(React.createElement(Onboarding,{reminders:model({view:'error',enable:()=>calls++}),onComplete:()=>{}}),async()=>{
  assert.ok(!document.querySelector('#setup-reminder-title'));
  await act(async()=>button('Continue').click());
  assert.ok(document.querySelector('#setup-reminder-title'));
  const input=document.querySelector('input');
  await act(async()=>{
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(input,'Test');
    input.dispatchEvent(new window.Event('input',{bubbles:true}));
  });
  assert.equal(button('Continue').disabled,false);
  await act(async()=>button('Continue').click());
  assert.ok(!document.querySelector('#setup-reminder-title'));assert.match(text(),/Begin walking in Scripture/);assert.equal(calls,0);
 });
});
