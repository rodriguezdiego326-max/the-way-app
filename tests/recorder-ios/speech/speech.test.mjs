import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matches,phrases} from './phrases.mjs';
for(const locale of Object.keys(phrases)){
  test(locale+' needs a complete phrase and confirmed removal',()=>{
    const text=phrases[locale].toUpperCase().replace(' ',',  ');
    assert.ok(matches(locale,{text,cleaned:true}));
    for(const alt of ['',text.slice(2),text+' hello',null,undefined])assert.ok(!matches(locale,{text:alt,cleaned:true}));
    assert.ok(!matches(locale,{text,cleaned:false}));
  });
}
test('no cross-language or unsupported passes',()=>{
  for(const lang of ['en-US','fr-FR','__proto__'])assert.ok(!matches(lang,{text:phrases['es-US'],cleaned:true}));
});
test('network disabled and recording bounded',()=>{
  const read=file=>readFileSync(new URL(file,import.meta.url),'utf8');
  assert.match(read('index.html'),/connect-src 'none'/);
  const code=read('Speech.swift');
  assert.match(code,/requiresOnDeviceRecognition = true/);
  assert.match(code,/record\(forDuration: 8\)/);
  assert.doesNotMatch(code+read('main.mjs'),/URLSession|fetch\(|localStorage|console\.|print\(/);
});
test('Spanish asset download requires opt-in and a supported Spanish locale',()=>{
  const model=readFileSync(new URL('Spanish.swift',import.meta.url),'utf8');
  assert.match(model,/guard install else/);
  assert.ok(model.indexOf('guard install else')<model.indexOf('downloadAndInstall'));
  assert.match(model,/locale.languageCode == "es"/);
  assert.doesNotMatch(model,/URLSession|print\(/);
});
