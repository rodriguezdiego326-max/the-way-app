import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const read=p=>fs.readFileSync(p,'utf8');
const js=ts.transpileModule(read('shared/churchEncoderHealth.ts'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {encoderHealth,isEncoderHealth}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
const id='church-feed-fixture';
test('not publishing never claims audio; distinguish inactive, buffering, completed, error and unknown',()=>{
 const p=[{identity:id,tracks:[{type:0}]}];
 assert.equal(encoderHealth(0,p,id),'waiting');assert.equal(encoderHealth(1,p,id),'buffering');assert.equal(encoderHealth(4,p,id),'waiting');
 for(const status of [3,undefined,99])assert.equal(encoderHealth(status,p,id),'unavailable');
});
test('only matching publisher with an active audio track is detected',()=>{
 assert.equal(encoderHealth(2,[{identity:'other',tracks:[{type:0}]}],id),'no_audio');
 assert.equal(encoderHealth(2,[{identity:id,tracks:[{type:1},{type:0,muted:true}]}],id),'no_audio');
 assert.equal(encoderHealth(2,[{identity:id,tracks:[{type:0,muted:false}]}],id),'audio_track');
 assert.equal(isEncoderHealth('audio_track'),true);assert.equal(isEncoderHealth('translated_audio_live'),false);
});
test('health is read-only, membership checked, no credentials or arbitrary destination',()=>{
 const edge=read('supabase/functions/church-live-feed-admin/index.ts');
 const health=edge.slice(edge.indexOf('if (action === "feed_health")'),edge.indexOf('if (action === "provision")'));
 assert.ok(edge.indexOf('not_a_church_member')<edge.indexOf('if (action === "feed_health")'));
 assert.ok(health.includes('get_church_live_provider_config_for_service'));
 assert.ok(health.includes('ingress.participantIdentity !== expectedSource'));
 assert.ok(health.includes('api.room.listParticipants(config.room_name)'));
 assert.ok(!/\.insert\(|\.update\(|createIngress\(|streamKey:|token:|serverUrl:/.test(health));
 assert.ok(edge.includes('"Cache-Control": "no-store"'));
});
test('ATEM and other encoder choices use receiving credentials not foreign secrets; retain alternate paths',()=>{
 const guide=read('src/components/ChurchEncoderGuide.tsx'),screen=read('src/screens/ChurchLiveTranslationScreen.tsx');
 assert.ok(guide.includes('Blackmagic ATEM')&&guide.includes('OBS / vMix / Wirecast')&&guide.includes('Restreaming service'));
 assert.ok(guide.includes('Do not paste your YouTube, Facebook or other private publishing key'));
 assert.ok(guide.includes('onClick={onPair}')&&!guide.includes('onClick={onLink}'));
 assert.ok(screen.includes("type={showStreamKey?'text':'password'}"));
 assert.ok(screen.includes('checkChurchEncoderHealth(churchId)')&&screen.includes('A detected audio track does not confirm audible speech'));
});

test('push-only church screen has no URL pull option or foreign key entry',()=>{
 const screen=read('src/screens/ChurchLiveTranslationScreen.tsx'),guide=read('src/components/ChurchEncoderGuide.tsx');
 assert.ok(screen.includes("useState<'equipment' | 'pair'>('equipment')"));
 assert.ok(!screen.includes('ChurchStreamSourcePanel')&&!screen.includes("setConnectionMode('link')"));
 assert.ok(!guide.includes('onLink'));
 assert.ok(screen.includes('SOLAPATH receiving server URL')&&screen.includes('SOLAPATH stream key'));
 assert.ok(screen.includes('healthRequest.current !== null'));
 assert.ok(screen.includes('window.setInterval(refreshVisible, 15000)'));
 assert.ok(screen.includes('window.clearInterval(interval)'));
 assert.ok(screen.includes('if (!canManageFeed) return;'));
 assert.ok(screen.includes("encoderHealth === 'audio_track'"));
 const backend=read('supabase/functions/church-live-feed-admin/index.ts');
 assert.ok(backend.includes('IngressInput.RTMP_INPUT')&&backend.includes('IngressInput.WHIP_INPUT'));
 assert.ok(!backend.includes('IngressInput.URL_INPUT'));
});
