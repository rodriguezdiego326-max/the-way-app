// Read-only diagnosis. Output contains public app/group metadata, never credentials or tester identities.
import {makeToken} from './staging-apple-api-auth.mjs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
const app='6845691284',group='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
const env=process.env;let stage='credential';
const report={schemaVersion:1,status:'READ_ONLY_INSPECTION',branch:env.CM_BRANCH,sourceCommit:env.CM_COMMIT,
 parent:execFileSync('git',['rev-parse','HEAD^'],{encoding:'utf8'}).trim(),projectBuildNumber:env.PROJECT_BUILD_NUMBER,
 configuredAppIdMatches:env.SOLAPATH_STAGING_APPLE_ID===app,
 credentialSource:!env.APP_STORE_CONNECT_PRIVATE_KEY?'default-file':env.APP_STORE_CONNECT_PRIVATE_KEY.startsWith('@file:')?'file-reference':env.APP_STORE_CONNECT_PRIVATE_KEY.startsWith('@env:')?'environment-reference':'inline'};
try{
 const token=makeToken(env);
 async function get(path){
  const r=await fetch('https://api.appstoreconnect.apple.com/v1/'+path,{redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token}});
  if(!r.ok)throw new Error('apple_http_'+r.status);
  const j=await r.json();if(j.links?.next)throw new Error('pagination');return j.data;
 }
 stage='app';const a=await get('apps/'+app);report.app={id:a.id,name:a.attributes.name,bundleId:a.attributes.bundleId};
 const groups=await get(`apps/${app}/betaGroups?limit=200`);
 report.groups=groups.map(g=>({id:g.id,name:g.attributes.name,isInternalGroup:g.attributes.isInternalGroup,
  hasAccessToAllBuilds:g.attributes.hasAccessToAllBuilds,publicLinkEnabled:g.attributes.publicLinkEnabled}));
 const testers=await get(`betaGroups/${group}/relationships/betaTesters?limit=200`);
 report.testers={count:testers.length,types:[...new Set(testers.map(t=>t.type))],idLengths:[...new Set(testers.map(t=>t.id.length))]};
 const builds=await get(`builds?filter[app]=${app}&limit=200`);
 report.builds=builds.map(b=>({id:b.id,version:b.attributes.version,processingState:b.attributes.processingState,
  buildAudienceType:b.attributes.buildAudienceType,expired:b.attributes.expired,usesNonExemptEncryption:b.attributes.usesNonExemptEncryption}));
 const target=builds.find(b=>b.attributes.version==='296');
 if(target){
  stage='target_app';report.targetApp=(await get(`builds/${target.id}/app`)).attributes.bundleId;
  stage='target_version';report.targetVersion=(await get(`builds/${target.id}/preReleaseVersion`)).attributes;
  stage='target_beta';report.targetBeta=(await get(`builds/${target.id}/buildBetaDetail`)).attributes;
  stage='target_testers';report.targetIndividualTesterCount=(await get(`builds/${target.id}/individualTesters?limit=200`)).length;
  stage='target_group';report.ownerHasTarget=(await get(`betaGroups/${group}/relationships/builds?limit=200`)).some(b=>b.id===target.id);
 }
}catch(error){report.status='READ_ONLY_INSPECTION_STOPPED';report.stage=stage;report.reason=/^apple_http_\d{3}$|^pagination$|^apple_key_unavailable$/.test(error.message)?error.message:'authentication_or_response_failed';report.errorCode=/^[A-Z_]{3,64}$/.test(error.code??'')?error.code:null;process.exitCode=1;}
mkdirSync('out/staging-owner-inspection',{recursive:true});
writeFileSync('out/staging-owner-inspection/inspection.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
