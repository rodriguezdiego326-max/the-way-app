import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const b=await build({entryPoints:[fileURLToPath(new URL('./release-feature-access.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
const {authorizeSubscriptionFeature:run}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const uid='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',family='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8',other='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf9';
const deps={resolvePurchaser:async()=>'free',resolveSharedFamily:async()=>null,resolveComplimentary:async()=>false,isOwner:async()=>false,authorizeResource:async()=>true,authorizeChurchTranslation:async()=>false};
test('free and privacy rights do not depend on billing availability',async()=>{
 const d={...deps,resolvePurchaser:async()=>assert.fail('not needed'),isOwner:async()=>assert.fail('not needed')};
 for(const f of ['bible_reading','personal_prayer','read_existing_data','export_own_data','delete_own_data'])assert.equal((await run(uid,f,null,d)).allowed,true);
});
test('resource authorization takes priority even for app owner and paid users',async()=>{
 const d={...deps,isOwner:async()=>true,resolvePurchaser:async()=>'family',authorizeResource:async()=>false};
 assert.equal((await run(uid,'family_child_profiles',family,d)).reason,'resource_forbidden');
 assert.equal((await run(null,'bible_reading',null,d)).reason,'sign_in_required');
});
test('accepted shared family seat gives plus and household-scoped features only',async()=>{
 const d={...deps,resolveSharedFamily:async()=>family};
 assert.equal((await run(uid,'ask_solapath_advanced',null,d)).allowed,true);
 assert.equal((await run(uid,'family_catechism',family,d)).allowed,true);
 assert.equal((await run(uid,'family_catechism',other,d)).allowed,false);
 assert.equal((await run(uid,'live_translation_personal',null,d)).allowed,false);
});
test('personal complimentary grant never grants family or church translation',async()=>{
 const d={...deps,resolveComplimentary:async(_a,s)=>s==='subscription'};
 assert.equal((await run(uid,'advanced_study',null,d)).allowed,true);
 assert.equal((await run(uid,'family_child_profiles',family,d)).allowed,false);
 assert.equal((await run(uid,'live_translation_church',family,d)).allowed,false);
});
test('unavailable paid data fails closed; church translation is independent',async()=>{
 const d={...deps,resolvePurchaser:async()=>{throw Error('unavailable')},authorizeChurchTranslation:async()=>true};
 assert.equal((await run(uid,'ask_solapath_advanced',null,d)).reason,'access_unavailable');
 assert.equal((await run(uid,'live_translation_church',family,d)).allowed,true);
});
