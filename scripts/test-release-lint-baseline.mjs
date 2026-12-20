import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blobDigest, verifyBaseline } from './check-release-lint-baseline.mjs';

const finding = {severity:2,ruleId:'fixture/rule',line:1,column:1,message:'fixture finding'};
function fixture(run) {
  const root=mkdtempSync(join(tmpdir(),'lint-baseline-'));
  try {
    const path=join(root,'fixture.ts'), bytes=Buffer.from('const x = 1;\n');
    writeFileSync(path,bytes);
    const baseline={files:{'fixture.ts':{blob:blobDigest(bytes),findings:[finding]}}};
    const report=[{filePath:path,messages:[{...finding}],errorCount:1,warningCount:0,fatalErrorCount:0}];
    return run(root,baseline,report,path);
  } finally { rmSync(root,{recursive:true,force:true}); }
}
test('exact findings and bytes pass',()=>fixture((r,b,p)=>assert.deepEqual(verifyBaseline(r,b,p,1),{errors:1,warnings:0})));
test('changed source bytes fail',()=>fixture((r,b,p,path)=>{writeFileSync(path,'changed');assert.throws(()=>verifyBaseline(r,b,p,1),/bytes changed/)}));
test('new finding fails even on registered source',()=>fixture((r,b,p)=>{p[0].messages.push({...finding,column:2});p[0].errorCount++;assert.throws(()=>verifyBaseline(r,b,p,1),/unregistered/)}));
test('a missing finding cannot silently change baseline',()=>fixture((r,b,p)=>{p[0].messages=[];p[0].errorCount=0;assert.throws(()=>verifyBaseline(r,b,p,0),/missing or changed/)}));
test('unregistered warning fails as well',()=>fixture((r,b,p)=>{p[0].messages.push({...finding,severity:1});p[0].warningCount++;assert.throws(()=>verifyBaseline(r,b,p,1),/unregistered/)}));
test('fatal failure and invalid CLI exit fail',()=>fixture((r,b,p)=>{p[0].messages[0].fatal=true;assert.throws(()=>verifyBaseline(r,b,p,1),/fatal/);assert.throws(()=>verifyBaseline(r,b,p,2),/invocation/)}));
test('duplicate results and inconsistent counts fail',()=>fixture((r,b,p)=>{assert.throws(()=>verifyBaseline(r,b,[...p,...p],1),/duplicate/);p[0].warningCount=4;assert.throws(()=>verifyBaseline(r,b,p,1),/counts/)}));
test('outside source tree fails',()=>fixture((r,b,p)=>{p[0].filePath='/outside.ts';assert.throws(()=>verifyBaseline(r,b,p,1),/out-of-tree/)}));
test('exit cannot claim a raw lint success',()=>fixture((r,b,p)=>assert.throws(()=>verifyBaseline(r,b,p,0),/exit disagrees/)));
