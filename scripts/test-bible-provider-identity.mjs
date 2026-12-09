import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function load(name,deps){
 const source=readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const ctx=vm.createContext({exports:{},require:id=>{if(!(id in deps))throw Error('unexpected import '+id);return deps[id]}});
 vm.runInContext(compiled,ctx);
 return ctx.exports;
}
for(const [name,code,other] of [['localWEBProvider','WEB','RV1909'],['localRV1909Provider','RV1909','WEB']]){
 test(name+' rejects wrong request and wrong asset before caching',async()=>{
  let calls=0,assetCode=other;
  const p=load(name,{'./jsonAsset':{fetchJsonAsset:async()=>{calls++;return {translation:assetCode,chapters:[{chapter:1,verses:[{verse:1,text:'Synthetic fixture'}]}]}}}})[name];
  await assert.rejects(p.getChapter(other,'Genesis',1),/Unsupported Bible translation/);
  assert.equal(calls,0);
  await assert.rejects(p.getChapter(code,'Genesis',1),/translation mismatch/);
  assetCode=code;
  assert.equal((await p.getChapter(code,'Genesis',1)).translation,code);
  assert.equal(calls,2);
  await p.getChapter(code,'Genesis',1);
  assert.equal(calls,2);
 });
}
test('Bible engine does not silently substitute text for unsupported translations',async()=>{
 let calls=0;
 const p={getChapter:async(translation,book,chapter)=>{calls++;return {translation,book,chapter,verses:[]}}};
 const e=load('bibleEngine',{'./supabase':{},'./bibleTypes':{BIBLE_BOOKS:[],getBook:()=>null},'./localWEBProvider':{localWEBProvider:p},'./localRV1909Provider':{localRV1909Provider:p}});
 for(const code of ['ESV','NASB','NBLA','KJV','RVR60','unexpected'])await assert.rejects(e.fetchChapter('Genesis',1,code),/not available/);
 assert.equal(calls,0);
 for(const code of ['WEB','RV1909'])assert.equal((await e.fetchChapter('Genesis',1,code)).translation,code);
 assert.equal(calls,2);
});
test('bundled translation directories contain 66 books with matching identity',()=>{
 for(const [dir,code] of [['web','WEB'],['rv1909','RV1909']]){
  const root=new URL('../src/data/bible/'+dir+'/',import.meta.url);
  const files=readdirSync(root).filter(n=>n.endsWith('.json')&&n!=='index.json');
  assert.equal(files.length,66);
  for(const file of files){
   const row=JSON.parse(readFileSync(new URL(file,root),'utf8'));
   assert.equal(row.translation,code,file);
   assert.ok(Array.isArray(row.chapters)&&row.chapters.length>0,file);
  }
 }
});
