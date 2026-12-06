import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=fs.readFileSync('src/lib/onboardingSetup.ts','utf8');
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {initialSetup,setupPayload,finishSetup}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const id='fixture-account';
const done={id,onboarding_completed:true,display_name:'Existing'};
const incomplete={id,onboarding_completed:false,display_name:'Existing',memory_enabled:true,app_language:'es',preferred_translation:'RV1909',available_time_minutes:10};
const data={...initialSetup('en',null),display_name:' New '};
const result=(data,error=null)=>({data,error});
test('new users opt into memory explicitly; existing choices retained',()=>{
 assert.equal(initialSetup('en',null).memory_enabled,false);
 assert.equal(initialSetup('es',null).preferred_translation,'RV1909');
 assert.equal(initialSetup('es',incomplete).memory_enabled,true);
 assert.equal(initialSetup('es',incomplete).display_name,'Existing');
 assert.equal(setupPayload(data).display_name,'New');
 assert.equal(setupPayload(data).season,null);
 assert.ok(!('ai_processing_consent' in setupPayload(data)));
 assert.ok(!('guide_completed_at' in setupPayload(data)));
});
test('already completed profile is not overwritten',async()=>{
 let writes=0;
 const p=await finishSetup({read:async()=>result(done),insert:async()=>{writes++;},updateIncomplete:async()=>{writes++;}},id,data,()=>true);
 assert.equal(p,done);assert.equal(writes,0);
});
test('new account inserts once; existing incomplete updates once',async()=>{
 for(const current of [null,incomplete]){
  let inserted=0,updated=0;
  const p=await finishSetup({read:async()=>result(current),insert:async()=>{inserted++;return result(done);},updateIncomplete:async()=>{updated++;return result(done);}},id,data,()=>true);
  assert.equal(p,done);assert.equal(inserted,current?0:1);assert.equal(updated,current?1:0);
 }
});
test('uncertain save verifies readback, never retries write',async()=>{
 let reads=0,writes=0;
 const p=await finishSetup({read:async()=>result(++reads===1?null:done),insert:async()=>{writes++;throw Error('lost response');},updateIncomplete:async()=>{throw Error('unexpected');}},id,data,()=>true);
 assert.equal(p,done);assert.equal(writes,1);assert.equal(reads,2);
});
test('read failure or stale account cannot write',async()=>{
 let writes=0;
 const a={read:async()=>result(null,'read failed'),insert:async()=>{writes++;},updateIncomplete:async()=>{writes++;}};
 await assert.rejects(finishSetup(a,id,data,()=>true),/not_confirmed/);
 await assert.rejects(finishSetup(a,id,data,()=>false),/account_changed/);
 assert.equal(writes,0);
});
test('zero-row conditional update returns completed readback or fails closed',async()=>{
 let reads=0;
 await assert.rejects(finishSetup({read:async()=>{reads++;return result(incomplete);},insert:async()=>{throw Error('unexpected');},updateIncomplete:async()=>result(null)},id,data,()=>true),/not_confirmed/);
 assert.equal(reads,2);
});
test('guarded write, optional guide and discovery source contracts',()=>{
 const app=fs.readFileSync('src/App.tsx','utf8'), onboarding=fs.readFileSync('src/components/Onboarding.tsx','utf8'),card=fs.readFileSync('src/components/JourneyDiscoveryCard.tsx','utf8');
 assert.ok(app.includes(".eq('id', userId).eq('onboarding_completed', false)"));
 assert.ok(app.includes('existingProfile={profile}'));
 assert.ok(!app.includes("source: 'onboarding' as const"));
 assert.ok(!app.includes("if (!loadedProfile.guide_completed_at)"));
 assert.ok(app.includes("onClose={() => setOverlay({ type: 'none' })}"));
 assert.ok(onboarding.includes('{step+1}/3'));
 assert.ok(onboarding.includes('OnboardingReminderCard model={reminders}'));
 assert.ok(card.includes('Suggestions, not tracked milestones'));
 assert.ok(!card.includes('supabase')&&!card.includes('localStorage'));
});
