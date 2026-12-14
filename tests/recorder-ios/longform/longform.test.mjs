import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sermons,verifyJoin,verifyParts} from './fixtures.mjs';
import {validAudio} from './audio-guard.mjs';
import {deviceWindow} from './window.mjs';
import {boundedRate,timingStep} from './synth.mjs';

test('speech timing adjustment remains inside supported macOS rate bounds',()=>{
 assert.equal(boundedRate(150,2,4.8),80);
 assert.equal(boundedRate(150,900,352),250);
 assert.equal(boundedRate(150,281.6,352),120);
 assert.throws(()=>boundedRate(150,Number.NaN,352));
});
test('speech timing search brackets oscillating measurements without relaxing the window',()=>{
 assert.deepEqual(timingStep(150,6,3,5.8),{done:false,rate:205,low:151,high:250});
 assert.deepEqual(timingStep(205,2.8,3,5.8,151,250),{done:false,rate:177,low:151,high:204});
 assert.equal(timingStep(151,2.8,3,5.8,151,151),null);
 assert.deepEqual(timingStep(120,4.8,3,5.8),{done:true,rate:120,low:80,high:250});
 assert.throws(()=>timingStep(79,4.8,3,5.8));
});
for(const f of sermons){
 test(f.lang+' long narration detects dropped paragraphs and repeated overlap',()=>{
  const full=f.opening+' '+f.seam+' '+f.closing;
  verifyJoin(full,f);
  assert.throws(()=>verifyJoin(full.replace(f.opening.split('\n\n')[0],''),f));
  assert.throws(()=>verifyJoin(full.replace(f.seam,f.seam+' '+f.seam),f));
  assert.throws(()=>verifyJoin(full.replace(f.seam,''),f));
 });
}
test('native split boundaries and byte limits reject wrong or missing exports',()=>{
 const parts=[{partIndex:0,startMs:0,endMs:363000,sizeBytes:2000000},{partIndex:1,startMs:357000,endMs:390000,sizeBytes:200000}];
 verifyParts(parts);
 for(const [field,value] of [['startMs',360000],['endMs',389000],['sizeBytes',5500001],['partIndex',2]])
  assert.throws(()=>verifyParts([parts[0],{...parts[1],[field]:value}]));
 assert.throws(()=>verifyParts(parts.slice(0,1)));
});
function mp4(duration,version=0){
 const box=(type,bytes)=>{const b=Buffer.alloc(bytes.length+8);b.writeUInt32BE(b.length);b.write(type,4);bytes.copy(b,8);return b;};
 const h=Buffer.alloc(version?36:24);h[0]=version;h.writeUInt32BE(1000,version?20:12);
 if(version)h.writeBigUInt64BE(BigInt(duration*1000),24);else h.writeUInt32BE(duration*1000,16);
 const all=Buffer.concat([box('ftyp',Buffer.from('M4A ')),box('moov',box('mvhd',h)),box('mdat',Buffer.alloc(1200))]);
 return all.buffer.slice(all.byteOffset,all.byteOffset+all.byteLength);
}
test('bounded native AAC header accepts both movie versions, rejects malformed and wrong duration',()=>{
 for(const version of [0,1]){
  assert.ok(validAudio(mp4(363,version),0));assert.ok(validAudio(mp4(33,version),1));
  assert.equal(validAudio(mp4(390,version),0),false);
 }
 assert.equal(validAudio(mp4(33),2),false);
 const bad=mp4(363);new DataView(bad).setUint32(0,0);assert.equal(validAudio(bad,0),false);
 assert.equal(validAudio(new ArrayBuffer(5500001),0),false);
});
test('window binds signed long source, two jobs, four single-use calls and expiry',()=>{
 const commit='a'.repeat(40),receipt={signedInternalOnly:true,generatedAudioOnly:true,nativeSplitting:true,
  sourceCommit:commit,buildNumber:333,bundleId:'com.rfgforge.solapath.staging',longform:sermons.map((f,i)=>({id:f.id,lang:f.lang,
   seconds:390,size:2400000,hash:String(i).repeat(64),timings:{opening:352,seam:4.8,closing:25}}))};
 const window=deviceWindow(new Date(Date.now()+20*60000).toISOString(),receipt,commit);
 assert.match(window.edge,/validAudio\(bytes,input.partIndex\)/);
 assert.match(window.edge,/insert\(\{job:input.jobId,part_index:input.partIndex\}\)/);
 assert.match(window.sql,/primary key\(job,part_index\)/);
 assert.doesNotMatch(window.edge,/SERVICE_ROLE|\.from\("sermon_/);
 assert.throws(()=>deviceWindow(new Date(Date.now()+40*60000).toISOString(),receipt,commit));
 assert.throws(()=>deviceWindow(new Date(Date.now()+60000).toISOString(),{...receipt,nativeSplitting:false},commit));
});
