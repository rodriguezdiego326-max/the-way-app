import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {generateKeyPairSync,privateDecrypt,constants,createHash} from 'node:crypto';
import {APP,BRANCH,COMMIT,createApi,startPayload,validateRequest,validateBuild,selectExisting,extractEvidence} from './codemagic-screen-sign.mjs';
import {encryptArtifact,validateReceipt,receiptFromZip,expectedModules} from './codemagic-screen-package.mjs';
import {unpack} from './owner-package.mjs';
const ipa=Buffer.from('synthetic signed archive fixture');
const receipt={sourceCommit:COMMIT,bundleId:'com.rfgforge.solapath.staging',signedInternalOnly:true,
 generatedAudioOnly:true,nativeSplitting:true,directCloudCheck:false,deviceQualified:false,releaseReady:false,
 simulatedTransport:true,buildNumber:339,ipaSha256:createHash('sha256').update(ipa).digest('hex'),
 screenCheck:{cases:15,actualIndexedDB:true,shippingModuleHashes:expectedModules},simulatorCheck:{status:'PASS',sourceCommit:COMMIT,buildNumber:339,simulator:true,completedCaseCount:15,passedCases:Array.from({length:15},(_,i)=>'case-'+i),realProviderCalls:0},
 longform:['en','es'].map((lang,i)=>({id:'61248115-0a13-48d4-8df6-8a72a331e20'+i,lang,seconds:390,size:2400000,hash:String(i).repeat(64)}))};
const build={id:'1'.repeat(24),app_id:APP,workflow:{id:'solapath-ios-sermon-screen-device',source:'file'},branch:BRANCH,
 commit:{hash:COMMIT},status:'finished',remote_access_enabled:false};
test('only reviewed signing request and commit are accepted',()=>{
 assert.equal(startPayload('sign','screen-request-1').inputs.reviewed_commit,COMMIT);
 assert.throws(()=>validateRequest({schemaVersion:1,operation:'deliver',requestId:'screen-request-1'}));
 assert.throws(()=>validateRequest({schemaVersion:1,operation:'sign',requestId:'screen-request-1',token:'secret'}));
 validateBuild(build,'sign',build.id);
 for(const change of [{branch:'main'},{commit:{hash:'0'.repeat(40)}},{remote_access_enabled:true},{tag:'release'}])
  assert.throws(()=>validateBuild({...build,...change},'sign',build.id));
});
test('duplicate or incomplete inventory stops before creating another build',()=>{
 assert.equal(selectExisting({data:[build]},'sign').id,build.id);
 assert.throws(()=>selectExisting({data:[build,build]},'sign'));
 assert.throws(()=>selectExisting({data:[],cursor:'more'},'sign'));
});
test('API token sent only to the fixed origin; an ambiguous POST is never repeated',async()=>{
 let attempts=0;
 const api=createApi('synthetic-token',{fetcher:async(url,opts)=>{
  attempts++;assert.equal(url,'https://codemagic.io/api/v3/apps/'+APP+'/builds');
  assert.equal(opts.headers['x-auth-token'],'synthetic-token');assert.equal(opts.redirect,'error');throw Error('unsafe raw body');
 },pause:async()=>{}});
 await assert.rejects(api('POST','/api/v3/apps/'+APP+'/builds',startPayload('sign','screen-request-1')),/api_launch_uncertain/);
 assert.equal(attempts,1);
 await assert.rejects(api('POST','/api/v3/elsewhere',{}),/unapproved_api_mutation/);
 assert.equal(attempts,1);
});
test('GET transport retry is bounded and returns no raw error body',async()=>{
 let attempts=0;
 const api=createApi('synthetic-token',{fetcher:async()=>{attempts++;return new Response('private raw body',{status:503});},pause:async()=>{}});
 await assert.rejects(api('GET','/api/v3/apps/'+APP),/codemagic_http_503/);assert.equal(attempts,3);
});
test('only a verified screen and simulator receipt can complete signing',()=>{
 assert.deepEqual(extractEvidence('untrusted log line\n'+JSON.stringify(receipt)),{receipt});
 for(const changed of [{nativeSplitting:false},{deviceQualified:true},{sourceCommit:'0'.repeat(40)},{signedInternalOnly:false},{directCloudCheck:true},{simulatedTransport:false},{screenCheck:{cases:14}},{simulatorCheck:{status:'STOPPED'}}])
  assert.throws(()=>validateReceipt({...receipt,...changed},COMMIT));
});
test('encrypted artifact is bound to receipt and intended transfer recipient',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:3072});
 const result=encryptArtifact(ipa,receipt,publicKey);
 const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256',
  oaepLabel:Buffer.from('SOLAPATH signed IPA '+receipt.ipaSha256)},Buffer.from(result.wrapped,'base64url'));
 assert.deepEqual(unpack(result.encrypted,receipt,key),ipa);
 assert.throws(()=>unpack(result.encrypted,{...receipt,buildNumber:340},key));
 assert.throws(()=>encryptArtifact(Buffer.from('wrong archive'),receipt,publicKey));
 key.fill(0);
});
test('Codemagic zipped verification is read without extracting unrelated files',()=>{
 const folder=mkdtempSync(tmpdir()+'/receipt-test-');
 try{
  writeFileSync(folder+'/verification.json',JSON.stringify(receipt));
  writeFileSync(folder+'/unrelated.txt','ignored');
  execFileSync('zip',['-q','receipt.zip','verification.json','unrelated.txt'],{cwd:folder});
  assert.deepEqual(JSON.parse(receiptFromZip(readFileSync(folder+'/receipt.zip'))),receipt);
  assert.throws(()=>receiptFromZip(Buffer.from('not a zip')));
 }finally{rmSync(folder,{recursive:true,force:true});}
});
