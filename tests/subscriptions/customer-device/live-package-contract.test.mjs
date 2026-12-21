import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {livePackageContract,OFFLINE_KEY} from './live-package-contract.mjs';
const a='a54596bf-7248-4e60-a144-2312b631bfb0',b='b54596bf-7248-4e60-a144-2312b631bfb0',f='c54596bf-7248-4e60-a144-2312b631bfb0';
const ea='solapath-owner-features-auditowner@example.invalid',eb='solapath-owner-features-auditadult@example.invalid';
const key='sb_publishable_synthetic_test_only';
const config={fixtures:{[ea]:a,[eb]:b},families:{[f]:[a,b]}};
const bytes=x=>Buffer.from(JSON.stringify(x));
const hash=x=>createHash('sha256').update(x).digest('hex');
const checker=(x=config,k=key,d=hash(bytes(x)))=>livePackageContract(bytes(x),d,k);
const code=x=>'const config='+JSON.stringify(x)+';const key="'+key+'";';
test('exact live configuration, fixture pairings and family scope are bound',()=>{
 const c=checker();
 assert.deepEqual(c.verifyJavaScript(code(config)),{configurationSha256:hash(bytes(config)),fixtureCount:2,familyCount:1});
});
test('rejects offline placeholder, malformed, service-role and missing keys',()=>{
 for(const k of [OFFLINE_KEY,'sb_secret_test_never_allowed','',null,undefined])assert.throws(()=>livePackageContract(bytes(config),hash(bytes(config)),k));
});
test('rejects drifted input digest and oversized manifest',()=>{
 assert.throws(()=>checker(config,key,'0'.repeat(64)));
 const huge=Buffer.alloc(16385);assert.throws(()=>livePackageContract(huge,hash(huge),key));
});
test('rejects foreign fixture identities, duplicate IDs, and unrelated family members',()=>{
 for(const x of [{fixtures:{'real@example.net':a},families:{}},{fixtures:{[ea]:a,[eb]:a},families:{}},{fixtures:{[ea]:a},families:{[f]:[b]}},{...config,password:'never'}])assert.throws(()=>checker(x));
});
test('rejects wrong or extra compiled fixture email and wrong account pairing',()=>{
 const c=checker();
 for(const x of [{fixtures:{[ea]:a},families:{}},{fixtures:{[ea]:b,[eb]:a},families:{[f]:[a,b]}},{fixtures:{...config.fixtures,'solapath-owner-features-extrafake@example.invalid':f},families:config.families}])assert.throws(()=>c.verifyJavaScript(code(x)));
});
test('rejects altered family mapping and missing real key',()=>{
 const c=checker();assert.throws(()=>c.verifyJavaScript(code({...config,families:{[f]:[a]}})));
 assert.throws(()=>c.verifyJavaScript(code({...config,families:{...config.families,'d54596bf-7248-4e60-a144-2312b631bfb0':[b]}})));
 assert.throws(()=>c.verifyJavaScript(code(config).replace(key,OFFLINE_KEY)));
 assert.throws(()=>c.verifyJavaScript(code(config)+'const previous="'+OFFLINE_KEY+'";'));
});
