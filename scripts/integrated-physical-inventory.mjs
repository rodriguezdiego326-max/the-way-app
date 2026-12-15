// Offline, pure guard draft; no network, credentials, signing, upload or mutation.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
export const APP='6847428040', BUNDLE='org.solapath.fixture.audioprotection',
 GROUP='93be9bb0-5d06-452d-9916-3f547abbec96', BUILD='6';
export const PRIOR=Object.freeze([
 'bf532283-ba41-4be1-be3d-7b56dd0996c3',
 '8d7b4429-0f8d-48a9-b1bc-93698649a19d',
 'fe6d2e71-499f-4991-a491-ddd4b2def36e',
 'bd513a00-e20f-4795-9559-9e59a9d5374e',
 '83773d81-9948-44e7-971c-d52f21fdda18'
]);
const OWNER='7d828f6c4e4ca59d4f73986811cfbca900e1412f08cc3199cf1ce9faace015fa';
const EMAIL='b9e269565ecabc79d7f35fd894dd95c10a1d88985e32f9e02e96e7b67e53d968';
const sha=v=>createHash('sha256').update(v).digest('hex');
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const guard=(ok,message)=>assert.ok(ok,message);
export function validateAudience(app, groups, testers, hashes=Object.freeze({id:OWNER,email:EMAIL})){
 guard(app?.id===APP&&app.type==='apps'&&app.attributes?.bundleId===BUNDLE&&app.attributes?.name==='SOLAPATH Protection Fixture','wrong fixture app');
 guard(Array.isArray(groups)&&groups.length===1,'wrong group count');
 const [g]=groups,a=g?.attributes;
 guard(g?.id===GROUP&&g.type==='betaGroups'&&a?.name==='SOLAPATH Protection Fixture Owner Only'&&a.isInternalGroup===true&&a.hasAccessToAllBuilds===false&&(a.publicLinkEnabled==null||a.publicLinkEnabled===false),'wrong group access');
 guard(Array.isArray(testers)&&testers.length===1,'wrong tester count');
 const [t]=testers;
 guard(t?.type==='betaTesters'&&uuid(t.id)&&typeof t.attributes?.email==='string'&&sha(t.id)===hashes.id&&sha(t.attributes.email.trim().toLowerCase())===hashes.email,'wrong owner identity');
 return {appId:APP,bundleId:BUNDLE,groupId:GROUP,internalOnly:true,automaticDistribution:false,testerCount:1,testerIdSha256:sha(t.id)};
}
function baseBuild(b,id,number){
 guard(b?.id===id&&b.type==='builds'&&uuid(id)&&b.attributes?.version===number&&b.attributes.processingState==='VALID'&&b.attributes.expired===false&&b.attributes.buildAudienceType==='INTERNAL_ONLY'&&b.attributes.usesNonExemptEncryption===false,'wrong exact build');
}
export function validateDetails(b,app,version,testers,beta,id,number,testing){
 baseBuild(b,id,number);
 guard(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE,'wrong build app');
 guard(version?.type==='preReleaseVersions'&&version.attributes?.version==='1.0'&&version.attributes.platform==='IOS','wrong build version');
 guard(Array.isArray(testers)&&testers.length===0&&beta?.type==='buildBetaDetails'&&beta.attributes?.externalBuildState==='NOT_APPLICABLE','unexpected external or individual access');
 if(testing)guard(beta.attributes.internalBuildState==='IN_BETA_TESTING','not available to internal tester');
}
export function validateInventory(builds,assigned,phase='before',newId=null){
 guard(['before','processed','assigned'].includes(phase),'unknown phase');
 guard(phase==='before'?newId===null:uuid(newId)&&!PRIOR.includes(newId),'wrong new id');
 guard(Array.isArray(builds)&&builds.length===PRIOR.length+(phase==='before'?0:1)&&new Set(builds.map(b=>b?.id)).size===builds.length,'unexpected build inventory');
 PRIOR.forEach((id,i)=>baseBuild(builds.find(b=>b.id===id),id,String(i+1)));
 if(newId)baseBuild(builds.find(b=>b.id===newId),newId,BUILD);
 const expected=[...PRIOR,...(phase==='assigned'?[newId]:[])].sort();
 guard(Array.isArray(assigned)&&assigned.every(b=>b?.type==='builds'&&uuid(b.id)),'wrong assignment inventory');
 assert.deepEqual(assigned.map(b=>b.id).sort(),expected);
}
export function validateAssignment(method,path,body,verifiedNewId){
 guard(method==='POST'&&path===`/v1/betaGroups/${GROUP}/relationships/builds`&&uuid(verifiedNewId)&&!PRIOR.includes(verifiedNewId),'unapproved mutation');
 assert.deepEqual(body,{data:[{type:'builds',id:verifiedNewId}]});
}
