import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {digest,verifyBinding,verifyPublicKey} from './fixture-binding.mjs';
const source='a'.repeat(40),now=100000,key='sb_publishable_abcdefghijklmnop123456789',config={fixtures:{'solapath-owner-features-abcdefgh@example.invalid':'a54596bf-7248-4e60-a144-2312b631bfb0'},families:{}};
const sha=x=>createHash('sha256').update(x).digest('hex');
const binding={version:1,project:'axlfbhiedcrefyffmfvs',bundle:'com.rfgforge.solapath.staging',source,marker:'customer-device-qualification-v1',configuration:config,publicKeySha256:sha(key),configurationSha256:digest(config),issuedAt:now-1000,expiresAt:now+5000,releaseEnabled:false,familyMutations:false,providerCalls:0};
const verify=(b=binding,k=key,s=source,t=now)=>verifyBinding(b,k,{source:s,now:t});
test('reviewed manifest binds exact source, key, configuration and expiry without passwords',()=>assert.deepEqual(verify().configuration,config));
test('source, key or configuration drift blocks the package',()=>{
 for(const b of [{...binding,source:'b'.repeat(40)},{...binding,publicKeySha256:'0'.repeat(64)},{...binding,configurationSha256:'0'.repeat(64)}])assert.throws(()=>verify(b));
 assert.throws(()=>verify(binding,'sb_publishable_offline_fixture_only'));
});
test('credentials, unsafe environments and expired bindings refused',()=>{
 for(const b of [{...binding,password:'do-not-embed'},{...binding,project:'other'},{...binding,bundle:'com.rfgforge.solapath'},{...binding,releaseEnabled:true},{...binding,familyMutations:true},{...binding,providerCalls:1},{...binding,expiresAt:now},{...binding,expiresAt:now+25*3600000}])assert.throws(()=>verify(b));
});
test('explicit alien or malformed exact identity remains denied even with matching hash',()=>{
 const c={fixtures:{'not-a-fixture@example.invalid':'a54596bf-7248-4e60-a144-2312b631bfb0'},families:{}};
 assert.throws(()=>verify({...binding,configuration:c,configurationSha256:digest(c)}));
 const d={fixtures:config.fixtures,families:{'a54596bf-7248-4e60-a144-2312b631bfb1':['a54596bf-7248-4e60-a144-2312b631bfb2']}};
 assert.throws(()=>verify({...binding,configuration:d,configurationSha256:digest(d)}));
});
test('actual settings control contract requires invalid-key rejection and no redirect',async()=>{
 const url='https://axlfbhiedcrefyffmfvs.supabase.co/auth/v1/settings';
 const make=(status,redirected=false)=>({url,status,redirected,json:async()=>({external:{email:true}})});
 await verifyPublicKey(key,async(u,opts)=>{assert.equal(u,url);assert.equal(opts.redirect,'error');return make(opts.headers.apikey===key?200:401)});
 await assert.rejects(verifyPublicKey(key,async()=>make(200)),/control_failed/);
 await assert.rejects(verifyPublicKey(key,async(u,opts)=>make(opts.headers.apikey===key?200:401,true)),/control_failed/);
});
