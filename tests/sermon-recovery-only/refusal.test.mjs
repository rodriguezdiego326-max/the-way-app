import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expectedRefusal,verifyExportRefusal} from './refusal.mjs';
function fixture({simulator=true,mode='refused',leak=false}={}){
 const calls=[];let attempted=false;
 return {calls,native:{probe:async(o)=>{calls.push(o?.restartPhase||'probe');if(o?.restartPhase&&attempted&&leak)throw Error('copy survived');return{simulator}},prepareOriginalAudioExport:async()=>{calls.push('prepare');attempted=true;if(mode==='refused')throw Error(expectedRefusal);if(mode==='other')throw Error('other error');return{sizeBytes:1}},cleanupOriginalAudioExport:async()=>calls.push('cleanup')}};
}
test('expected real refusal requires absent before cleanup and repeated idempotent cleanup',async()=>{const {native,calls}=fixture();await verifyExportRefusal(native,'a.m4a','token');assert.deepEqual(calls,['probe','audioExportAbsent','prepare','audioExportAbsent','cleanup','cleanup','audioExportAbsent']);});
test('physical device cannot use recovery-only refusal path',async()=>{const {native,calls}=fixture({simulator:false});await assert.rejects(verifyExportRefusal(native,'a.m4a','token'),/requires simulator/);assert.deepEqual(calls,['probe']);});
test('unexpected refusal and successful export cannot satisfy recovery-only gate',async()=>{for(const mode of ['other','success']){const {native}=fixture({mode});await assert.rejects(verifyExportRefusal(native,'a.m4a','token'),mode==='other'?/other error/:/strict qualification required/);}});
test('a seed or copy left behind stops before any recovery cleanup',async()=>{const {native,calls}=fixture({leak:true});await assert.rejects(verifyExportRefusal(native,'a.m4a','token'),/copy survived/);assert.ok(!calls.includes('cleanup'));});
