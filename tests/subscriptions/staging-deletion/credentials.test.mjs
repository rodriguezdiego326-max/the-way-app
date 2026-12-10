// Evaluate only the pure password generator. Never import service clients.
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {assemble} from './build.mjs';

test('every synthetic login has its own password within the Auth limit',()=>{
  const file=assemble()['staging-deletion-rehearsal']['exercise.ts'];
  const ast=ts.createSourceFile('exercise.ts',file,ts.ScriptTarget.ES2022);
  const fn=ast.statements.filter(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='fixturePassword');
  assert.equal(fn.length,1);
  const make=runInNewContext('('+fn[0].getText(ast)+')',{crypto},{timeout:500});
  const samples=new Set();
  for(let i=0;i<32;i++){
    const value=make();
    assert.ok(typeof value==='string' && Buffer.byteLength(value)>=32 && Buffer.byteLength(value)<=72);
    assert.ok(/[a-z]/.test(value)&&/[A-Z]/.test(value)&&/\d/.test(value)&&/!/.test(value));
    samples.add(value);
  }
  assert.equal(samples.size,32);
  assert.match(file,/password:fixturePassword\(\)/);
});
