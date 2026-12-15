// Shipping capture recovery orchestration with synthetic storage/native boundaries.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=ts.transpileModule(readFileSync('src/lib/sermonCaptureRecovery.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture() {
 const rows=[{id:'a',profileId:'owner',fileName:'a.m4a'},{id:'b',profileId:'owner',fileName:'b.m4a'},{id:'c',profileId:'peer',fileName:'c.m4a'}];
 const inspected=[],adopted=[];const outputs={};
 const store={isSermonAccountErasureActive:()=>false,listSermonDeletions:async()=>[],listSermonCaptureIntents:async owner=>rows.filter(r=>r.profileId===owner),finishSermonCapture:async (intent,ms)=>{adopted.push([intent.id,ms]);}};
 let inspect=async file=>file==='b.m4a'?{state:'unreadable'}:{state:'readable',durationMs:1234};
 vm.runInNewContext(code,{exports:outputs,require:name=>name==='@/lib/sermonRecorderNative'?{sermonRecorderNative:{inspectInterruptedRecording:async ({fileName})=>{inspected.push(fileName);return inspect(fileName);}}}:store});
 return {recover:outputs.recoverSermonCaptures,inspect:outputs.inspectSermonCaptureCandidates,select:outputs.recoverSelectedSermonCapture,inspected,adopted,setInspect:fn=>{inspect=fn;},store};
}
test('owner recovery adopts only exact, readable, journaled audio; unreadable and peer files untouched',async()=>{
 const f=fixture();
 const result=await f.recover('owner',async()=>true);
 assert.equal(result.recovered,1);assert.equal(result.unresolved,1);
 assert.deepEqual(f.inspected,['a.m4a','b.m4a']);assert.deepEqual(f.adopted,[['a',1234]]);
});
test('session loss during inspection blocks adoption and any later inspection',async()=>{
 const f=fixture();let active=true;
 f.setInspect(async()=>{active=false;return{state:'readable',durationMs:1234};});
 await f.recover('owner',async()=>active);
 assert.deepEqual(f.inspected,['a.m4a']);assert.deepEqual(f.adopted,[]);
});
test('missing/native failure and active files are not adopted or deleted',async()=>{
 const f=fixture();f.setInspect(async file=>{if(file==='a.m4a')return{state:'active'};throw Error('unavailable');});
 const result=await f.recover('owner',async()=>true);
 assert.equal(result.recovered,0);assert.equal(result.unresolved,1);assert.deepEqual(f.adopted,[]);
});
test('failed metadata write remains unresolved without claiming adoption',async()=>{
 const f=fixture();f.store.finishSermonCapture=async()=>{throw Error('quota');};
 const result=await f.recover('owner',async()=>true);
 assert.equal(result.recovered,0);assert.equal(result.unresolved,2);
});

test('list read-only; explicit exact owner selection is required to adopt audio',async()=>{
 const f=fixture();const rows=await f.inspect('owner',async()=>true);
 assert.equal(rows.length,2);assert.equal(rows[0].state,'readable');assert.equal(rows[1].state,'unreadable');
 assert.deepEqual(f.adopted,[]);
 await assert.rejects(f.select('owner','c',async()=>true));assert.deepEqual(f.adopted,[]);
 await f.select('owner','a',async()=>true);assert.deepEqual(f.adopted,[['a',1234]]);
});
test('pending deletion and active or unavailable native status cannot become recoverable',async()=>{
 const f=fixture();f.store.listSermonDeletions=async()=>[{id:'a'}];
 f.setInspect(async()=>{throw Error('unavailable');});
 const rows=await f.inspect('owner',async()=>true);
 assert.equal(rows.length,1);assert.equal(rows[0].state,'unavailable');assert.deepEqual(f.inspected,['b.m4a']);
 await assert.rejects(f.select('owner','a',async()=>true));assert.deepEqual(f.adopted,[]);
});
test('disappearing session during confirmation prevents any adoption',async()=>{
 const f=fixture();let current=true;
 f.setInspect(async()=>{current=false;return{state:'readable',durationMs:1234};});
 await assert.rejects(f.select('owner','a',async()=>current));assert.deepEqual(f.adopted,[]);
});
