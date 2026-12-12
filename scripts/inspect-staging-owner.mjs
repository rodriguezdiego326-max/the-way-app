// Read-only diagnosis. Output contains public app/group metadata, never credentials or tester identities.
import {createPrivateKey,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
const app='6845691284',group='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const now=Math.floor(Date.now()/1000),env=process.env;
const report={schemaVersion:1,status:'READ_ONLY_INSPECTION',branch:env.CM_BRANCH,sourceCommit:env.CM_COMMIT,
 parent:execFileSync('git',['rev-parse','HEAD^'],{encoding:'utf8'}).trim(),projectBuildNumber:env.PROJECT_BUILD_NUMBER,
 configuredAppIdMatches:env.SOLAPATH_STAGING_APPLE_ID===app};
try{
 const value=encode({alg:'ES256',kid:env.APP_STORE_CONNECT_KEY_IDENTIFIER,typ:'JWT'})+'.'+
  encode({iss:env.APP_STORE_CONNECT_ISSUER_ID,iat:now-5,exp:now+240,aud:'appstoreconnect-v1'});
 const token=value+'.'+sign('sha256',Buffer.from(value),{key:createPrivateKey(env.APP_STORE_CONNECT_PRIVATE_KEY),dsaEncoding:'ieee-p1363'}).toString('base64url');
 async function get(path){
  const r=await fetch('https://api.appstoreconnect.apple.com/v1/'+path,{redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token}});
  if(!r.ok)throw new Error('apple_http_'+r.status);
  const j=await r.json();if(j.links?.next)throw new Error('pagination');return j.data;
 }
 const a=await get('apps/'+app);report.app={id:a.id,name:a.attributes.name,bundleId:a.attributes.bundleId};
 const groups=await get(`apps/${app}/betaGroups?limit=200`);
 report.groups=groups.map(g=>({id:g.id,name:g.attributes.name,isInternalGroup:g.attributes.isInternalGroup,
  hasAccessToAllBuilds:g.attributes.hasAccessToAllBuilds,publicLinkEnabled:g.attributes.publicLinkEnabled}));
 const testers=await get(`betaGroups/${group}/relationships/betaTesters?limit=200`);
 report.testers={count:testers.length,types:[...new Set(testers.map(t=>t.type))],idLengths:[...new Set(testers.map(t=>t.id.length))]};
 const builds=await get(`builds?filter[app]=${app}&limit=200`);
 report.builds=builds.map(b=>({id:b.id,version:b.attributes.version,processingState:b.attributes.processingState,
  buildAudienceType:b.attributes.buildAudienceType,expired:b.attributes.expired}));
}catch(error){report.status='READ_ONLY_INSPECTION_STOPPED';report.reason=/^apple_http_\d{3}$|^pagination$/.test(error.message)?error.message:'authentication_or_response_failed';process.exitCode=1;}
mkdirSync('staging-owner-inspection',{recursive:true});
writeFileSync('staging-owner-inspection/inspection.json',JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
