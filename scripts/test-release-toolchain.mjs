import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const cli=dirname(require.resolve('@capacitor/cli/package.json'));
const {extractTemplate}=require(join(cli,'dist/util/template.js'));

test('Capacitor resolves the reviewed tar fix from the exact lock',()=>{
 const installed=require(require.resolve('tar/package.json',{paths:[cli]}));
 const lock=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url)));
 assert.equal(installed.version,'8.0.2');assert.equal(lock.packages['node_modules/tar'].version,installed.version);
 assert.equal(lock.packages['node_modules/tar'].dev,true);
});
for(const name of readdirSync(join(cli,'assets')).filter(n=>n.endsWith('.tar.gz'))){
 test('actual Capacitor extractor accepts '+name,async()=>{
  const folder=mkdtempSync(join(tmpdir(),'solapath-template-'));
  try{
   writeFileSync(join(folder,'control.txt'),'keep');
   const target=join(folder,'extracted');await extractTemplate(join(cli,'assets',name),target);
   assert.ok(statSync(target).isDirectory());assert.ok(readdirSync(target).length>0);
   assert.equal(readFileSync(join(folder,'control.txt'),'utf8'),'keep');
  }finally{rmSync(folder,{recursive:true,force:true});}
 });
}
