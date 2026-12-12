// V3 client qualification core. Only the exact-source manual CI entry may execute it.
// No admin API, refresh, app writes or cleanup of users.
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {canonicalJson} from './prepare-staging-export-hosted.mjs';
import {buildPersonalHostedPacket} from './prepare-staging-personal-hosted.mjs';
import {matchPersonalExport} from './check-staging-personal-export-file.mjs';
import {FIXTURE_V3 as FIXTURE,buildPersonalFixture} from '../tests/subscriptions/staging-export/personal/hosted-model.mjs';
import {specs as personal} from '../tests/subscriptions/staging-export/personal/synthetic-fixture.mjs';
import {ROOT,PROJECT,LABELS,EMAILS,SHA,TABLES as ORIGINAL_TABLES,exact,requireThat} from '../tests/subscriptions/staging-export/hosted/model.mjs';
import {transport,clientAdapter,inspectBearer,reasonOf,primary} from '../tests/subscriptions/staging-export/personal/transport.mjs';
import {collectorFor} from '../tests/subscriptions/staging-export/personal/collector.mjs';
import {validateExecution,validatePersonalInstalled,installedPersonalRecord,installedBaseline} from '../tests/subscriptions/staging-export/personal/execution-context.mjs';
const TABLES=[...ORIGINAL_TABLES,...Object.keys(personal)];
const isFamily=t=>t.startsWith('family_')||t==='catechism_progress';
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
export async function qualify({manifest,env=process.env,now=Date.now,fetchImpl=fetch,
  currentCommit=()=>git(['rev-parse','HEAD']),workingTreeClean=()=>git(['status','--porcelain'])==='',
  readInstallation=installedPersonalRecord,readBaseline=installedBaseline,originalRecord}={}){
  const report={schemaVersion:3,fixtureId:FIXTURE,projectRef:PROJECT,sourceCommit:null,status:'blocked',code:null,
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
    const source=currentCommit();validateExecution(env,source,workingTreeClean());
    report.sourceCommit=source;
    const baseline=readBaseline();packet=buildPersonalHostedPacket(manifest.input,baseline,source,{record:originalRecord});requireThat(isDeepStrictEqual(packet.manifest,manifest),'source_changed');
    validatePersonalInstalled(packet,readInstallation());
    config=validateConfig(rawConfig,manifest,now());fixture=buildPersonalFixture(manifest.input,baseline,{record:originalRecord});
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
      await check(a+'_export_exact',async()=>{const value=await collectorFor(clientAdapter(scoped,ctx))(ctx.id);matchPersonalExport(value,packet.expected[a],now());});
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
          const row=(fixture.perActor[b][table]??fixture.old.perActor[b][table])[0];
          const r=await channel.rows(table,primary(table),row[primary(table)],0,ctx);
          requireThat(r.count===0&&r.data.length===0,'expected_records_mismatch');
        });
      }
      if(a==='C')for(const table of TABLES.filter(isFamily))await check('C_shared_'+table,async()=>{
        const row=(fixture.perActor.A[table]??fixture.old.perActor.A[table])[0],expected=packet.expected.C[table][0],r=await channel.rows(table,primary(table),row[primary(table)],0,ctx);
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
  requireThat(r.schemaVersion===3&&r.fixtureId===FIXTURE&&r.projectRef===PROJECT&&(r.sourceCommit===null||SHA.test(r.sourceCommit))&&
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
