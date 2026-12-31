import c from '@sparticuz/chromium';
const executablePath=await c.executablePath();
import test from 'node:test';import assert from 'node:assert/strict';
import { browserConnect,validateLive } from './reconnect-browser.mjs';
const expiry=Math.floor(Date.now()/1000)+600;
const token=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')+'.'+
 Buffer.from(JSON.stringify({exp:expiry,sub:'fixture',video:{roomJoin:true,room:'fixture'}})).toString('base64url')+'.fake';
for(const [status,body,definitive] of [[404,'requested room does not exist',false],[404,'unknown route',false],[403,'denied',false],[401,'unauthorized',true],[500,'server error',false]]){
 test('real SDK local signaling result '+status+' '+body,async()=>{
  const r=await browserConnect({url:'',token,expiry,fixtureStatus:status,fixtureBody:body,executablePath});
  assert.equal(r.event,'rejected');assert.equal(r.token_still_valid,true);assert.equal(r.definitive_rejection,definitive);assert.equal(r.connected,false);
  assert.ok(r.fixture_upgrades>=1);assert.ok(r.fixture_validations>=1);
 });
}
test('reject malformed live config',()=>assert.throws(()=>validateLive({peer:{}})));

const r='church-pair-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222';
const identity='listener-33333333-3333-4333-8333-333333333333',host='test-example-not-real.livekit.cloud';
function scoped(alias){const now=Math.floor(Date.now()/1000);const payload={sub:identity,iat:now,nbf:now,exp:now+480,video:{room:r,roomJoin:true,canSubscribe:true,canPublish:false,canPublishData:false}}; if(alias!==undefined)payload.identity=alias;return {expected_host:host,expected_room:r,peer:{host,room:r,role:'listener',identity,publisher:'church-pair-feed-'+r.slice(-36),seconds:175,token:'test.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.test'}}}
test('provider identity alias must exactly equal signed subject',()=>{assert.ok(validateLive(scoped(identity)));assert.ok(validateLive(scoped(undefined)));for(const bad of ['wrong',null,42])assert.throws(()=>validateLive(scoped(bad)))});

test('reject long token and missing nbf',()=>{for(const change of [p=>p.exp+=1,p=>delete p.nbf,p=>p.iat-=1]){const cfg=scoped(identity);const parts=cfg.peer.token.split('.');const p=JSON.parse(Buffer.from(parts[1],'base64url'));change(p);parts[1]=Buffer.from(JSON.stringify(p)).toString('base64url');cfg.peer.token=parts.join('.');assert.throws(()=>validateLive(cfg));}});
