// Local CLI by default; a separate reviewed CI entry supplies its explicit mode.
// No admin API, refresh, app writes or cleanup of users.
import {execFileSync} from 'node:child_process';
import {writeFileSync,openSync,closeSync,constants} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {readExportFile} from './check-staging-export-file.mjs';
import {buildHostedPacket,canonicalJson,outsideDirectory} from './prepare-staging-export-hosted.mjs';
import {ROOT,PROJECT,FIXTURE,LABELS,EMAILS,SHA,TABLES,exact,requireThat,buildFixture} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {transport,clientAdapter,inspectBearer,reasonOf} from '../tests/subscriptions/staging-export/hosted/transport.mjs';
import {collectorFor} from '../tests/subscriptions/staging-export/hosted/collector.mjs';
import {validateExecution,validateInstalledPacket,installedRecord} from '../tests/subscriptions/staging-export/hosted/execution-context.mjs';
const isFamily=t=>t.startsWith('family_');
export const CASES=LABELS.flatMap(a=>[a+'_issued_bearer',a+'_export_exact',...(a==='A'?['A_pagination']:[]),
  ...LABELS.filter(b=>b!==a).flatMap(b=>TABLES.filter(t=>!(b==='C'&&isFamily(t))&&!(a==='C'&&b==='A'&&isFamily(t))).map(t=>`${a}_${b}_${t}_denied`)),
  ...(a==='C'?TABLES.filter(isFamily).map(t=>'C_shared_'+t):[])]).concat(LABELS.map(a=>a+'_local_signout'));
const git=args=>execFileSync('git',args,{cwd:ROOT,encoding:'utf8',env:{PATH:process.env.PATH,
  GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).trim();
export function validateConfig(raw,manifest,now){
  requireThat(typeof raw==='string'&&raw.length<32768);const c=canonicalJson(raw);
  requireThat(exact(c,['projectRef','preflight','accounts'])&&c.projectRef===PROJECT);
  const fields=['checkedAt','apiSchemas','maxRows','fixtureValuesVerified','controlsDisabled','securityNotificationsOff','authHooksAbsent'];
  requireThat(exact(c.preflight,fields)&&isDeepStrictEqual([...c.preflight.apiSchemas].sort(),['graphql_public','public'])&&c.preflight.maxRows===1000);
  const at=Date.parse(c.preflight.checkedAt);
  requireThat(Number.isFinite(at)&&at<=now&&now-at<=15*60000&&fields.slice(3).every(k=>c.preflight[k]===true),'prerequisite_failed');
  requireThat(exact(c.accounts,LABELS));
  for(const a of LABELS)requireThat(exact(c.accounts[a],['email','password'])&&c.accounts[a].email===EMAILS[a]&&
    typeof c.accounts[a].password==='string'&&c.accounts[a].password.length>=20&&c.accounts[a].password.length<=256&&manifest.input.actorIds[a]);
  requireThat(new Set(LABELS.map(a=>c.accounts[a].password)).size===3);return c;
}
export function matchExport(value,wanted,now){
  requireThat(exact(value,['exported_at','export_manifest',...Object.keys(wanted)]),'expected_records_mismatch');
  const t=Date.parse(value.exported_at);
  requireThat(typeof value.exported_at==='string'&&Number.isFinite(t)&&new Date(t).toISOString()===value.exported_at&&t<=now+60000&&now-t<=15*60000,'expected_records_mismatch');
  requireThat(isDeepStrictEqual(value.export_manifest,{schema_version:1,scope:'listed_account_records',snapshot:'sequential_reads',
    table_counts:Object.fromEntries(Object.entries(wanted).map(([k,v])=>[k,v.length]))}),'expected_records_mismatch');
  for(const [table,rows] of Object.entries(wanted))requireThat(isDeepStrictEqual(value[table],rows),'expected_records_mismatch');
}
export async function qualify({manifest,env=process.env,now=Date.now,fetchImpl=fetch,
  currentCommit=()=>git(['rev-parse','HEAD']),workingTreeClean=()=>git(['status','--porcelain'])==='',
  executionMode='local',readInstallation=installedRecord}={}){
  const report={schemaVersion:1,fixtureId:FIXTURE,projectRef:PROJECT,sourceCommit:null,status:'blocked',code:null,
    cases:[],counts:null,clientChecksPassed:false,independentInventoryRequired:true,preflightBasis:'operator_attestation',
    genuineAuthEvidence:'not_established',deviceQualified:false,fullA17Pass:false,fullStageAQualified:false,productionReleaseReady:false};
  const sessions={},channel=transport({fetchImpl,now});let config,fixture,packet;
  const check=async(name,work)=>{
    requireThat(CASES.includes(name)&&!report.cases.some(c=>c.name===name),'prerequisite_failed');
    try{await work();report.cases.push({name,pass:true,reason:'matched'});return true;}
    catch(e){report.cases.push({name,pass:false,reason:reasonOf(e)});return false;}
  };
  const rawConfig=env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON;delete env.SOLAPATH_STAGING_EXPORT_CONFIG_JSON;
  try{
    const source=currentCommit();validateExecution(env,source,workingTreeClean(),executionMode);
    report.sourceCommit=source;
    packet=buildHostedPacket(manifest.input,source);requireThat(isDeepStrictEqual(packet.manifest,manifest),'source_changed');
    if(executionMode==='approved_ci')validateInstalledPacket(manifest,readInstallation());
    config=validateConfig(rawConfig,manifest,now());fixture=buildFixture(manifest.input);
    for(const a of LABELS){
      const ok=await check(a+'_issued_bearer',async()=>{
        const r=await channel.request('/auth/v1/token?grant_type=password','POST',config.accounts[a]);
        requireThat(r.status===200&&r.body?.user?.id===manifest.input.actorIds[a]&&r.body.token_type==='bearer','identity_mismatch');
        const ctx={id:manifest.input.actorIds[a],email:EMAILS[a],token:r.body.access_token};inspectBearer(ctx.token,ctx.id,now());
        // Retain only the original access bearer; discard the response/refresh token.
        sessions[a]=ctx;
        await clientAdapter(channel,ctx).auth.getUser();
      });
      if(!ok)continue;
      const ctx=sessions[a],pages=[];
      const scoped={...channel,rows:async(...args)=>{const r=await channel.rows(...args);pages.push({table:args[0],offset:args[3],rows:r.data.length});return r;}};
      await check(a+'_export_exact',async()=>{const value=await collectorFor(clientAdapter(scoped,ctx))(ctx.id);matchExport(value,packet.expected[a],now());});
      if(a==='A')await check('A_pagination',async()=>{
        const reads=pages.filter(p=>p.table==='memories');
        requireThat(reads.length>=5&&reads.reduce((n,p)=>n+p.rows,0)===1005&&reads[0].offset===0&&
          reads.every((p,i)=>i===0||p.offset===reads[i-1].offset+reads[i-1].rows)&&
          reads.at(-1).offset+reads.at(-1).rows>1000,'expected_records_mismatch');
      });
      // Failure in one category does not suppress safe independent boundary reads.
      for(const b of LABELS.filter(b=>b!==a))for(const table of TABLES){
        if((b==='C'&&isFamily(table))||(a==='C'&&b==='A'&&isFamily(table)))continue;
        await check(`${a}_${b}_${table}_denied`,async()=>{
          const r=await channel.rows(table,'id',fixture.perActor[b][table][0].id,0,ctx);
          requireThat(r.count===0&&r.data.length===0,'expected_records_mismatch');
        });
      }
      if(a==='C')for(const table of TABLES.filter(isFamily))await check('C_shared_'+table,async()=>{
        const expected=fixture.perActor.A[table][0],r=await channel.rows(table,'id',expected.id,0,ctx);
        requireThat(r.count===1&&r.data.length===1&&isDeepStrictEqual(Object.fromEntries(Object.keys(expected).map(k=>[k,r.data[0][k]])),expected),'expected_records_mismatch');
      });
    }
  }catch(e){report.code=reasonOf(e);}
  finally{
    config=undefined;
    for(const a of LABELS)if(sessions[a])await check(a+'_local_signout',async()=>{
      const r=await channel.request('/auth/v1/logout?scope=local','POST',undefined,sessions[a]);requireThat(r.status===204,'response_invalid');
    });
    for(const name of CASES)if(!report.cases.some(c=>c.name===name))report.cases.push({name,pass:false,reason:'not_run'});
    report.cases.sort((a,b)=>CASES.indexOf(a.name)-CASES.indexOf(b.name));
    report.counts={...channel.counts};
    report.clientChecksPassed=report.code===null&&report.cases.every(c=>c.pass);
    if(report.clientChecksPassed){report.status='client_checks_passed';report.genuineAuthEvidence='provider_issued_and_auth_accepted';}
    for(const a of LABELS)delete sessions[a];
  }
  return report;
}
export function validateReceipt(r){
  requireThat(exact(r,['schemaVersion','fixtureId','projectRef','sourceCommit','status','code','cases','counts','clientChecksPassed',
    'independentInventoryRequired','preflightBasis','genuineAuthEvidence','deviceQualified','fullA17Pass','fullStageAQualified','productionReleaseReady']));
  requireThat(r.schemaVersion===1&&r.fixtureId===FIXTURE&&r.projectRef===PROJECT&&(r.sourceCommit===null||SHA.test(r.sourceCommit))&&
    ['blocked','client_checks_passed'].includes(r.status)&&r.independentInventoryRequired===true&&r.preflightBasis==='operator_attestation'&&
    [r.deviceQualified,r.fullA17Pass,r.fullStageAQualified,r.productionReleaseReady].every(v=>v===false));
  requireThat(r.code===null||['configuration_invalid','source_changed','route_blocked','network_failure','response_invalid','response_too_large',
    'token_invalid','expired_or_near_expiry','identity_mismatch','expected_records_mismatch','prerequisite_failed','check_failed'].includes(r.code));
  requireThat(Array.isArray(r.cases)&&r.cases.length===CASES.length&&r.cases.every((c,i)=>exact(c,['name','pass','reason'])&&c.name===CASES[i]&&
    typeof c.pass==='boolean'&&(c.pass?c.reason==='matched':['configuration_invalid','source_changed','route_blocked','network_failure','response_invalid',
      'response_too_large','token_invalid','expired_or_near_expiry','identity_mismatch','expected_records_mismatch','prerequisite_failed','check_failed','not_run'].includes(c.reason))));
  requireThat(exact(r.counts,['requests','passwordSignins','authReads','tableReads','localSignouts','refreshRequests','privilegedRequests'])&&
    Object.values(r.counts).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=600)&&r.counts.refreshRequests===0&&r.counts.privilegedRequests===0);
  const pass=r.code===null&&r.cases.every(c=>c.pass);
  requireThat(r.counts.requests===r.counts.passwordSignins+r.counts.authReads+r.counts.tableReads+r.counts.localSignouts&&
    r.counts.passwordSignins<=3&&r.counts.localSignouts<=3&&(!pass||(r.counts.passwordSignins===3&&r.counts.localSignouts===3)));
  requireThat(r.clientChecksPassed===pass&&(r.status==='client_checks_passed')===pass&&
    r.genuineAuthEvidence===(pass?'provider_issued_and_auth_accepted':'not_established'));
  return {status:r.status,checks:r.cases.length,passed:r.cases.filter(c=>c.pass).length,fullA17Pass:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  let fd;
  try{requireThat(process.argv.length===4);const output=resolve(process.argv[3]);outsideDirectory(dirname(output));
    const manifest=canonicalJson(readExportFile(process.argv[2]));
    // Reserve before any request; an existing file cannot cause a late rerun surprise.
    fd=openSync(output,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|(constants.O_NOFOLLOW??0),0o600);
    const result=await qualify({manifest});
    const summary=validateReceipt(result);writeFileSync(fd,JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(summary));if(!result.clientChecksPassed)process.exitCode=1;
  }catch{console.error('a17_hosted_qualification_blocked');process.exitCode=1;}finally{if(fd!==undefined)closeSync(fd);}
}
