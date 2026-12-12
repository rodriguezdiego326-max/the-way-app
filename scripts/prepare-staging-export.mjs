// Prepare a local review packet, never seed data, authenticate or dispatch a run.
import {mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {isAbsolute,relative,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT,STAGING_REF} from './privacy-data-inventory.mjs';
import {buildSyntheticFixture} from '../tests/subscriptions/staging-export/synthetic-fixture.mjs';

export function prepareExportPacket(directory){
 try{
  if(typeof directory!=='string'||!isAbsolute(directory))throw Error('invalid');
  const out=resolve(directory),inside=p=>{const r=relative(realpathSync(ROOT),p);return !r.startsWith('..')&&!isAbsolute(r);};
  if(inside(out))throw Error('invalid');
  mkdirSync(out,{recursive:true});if(inside(realpathSync(out)))throw Error('invalid');
  const records=[];
  for(const actor of ['A','B']){
   const {expected}=buildSyntheticFixture(actor),file='a17-'+actor+'.expected.json';
   writeFileSync(resolve(out,file),JSON.stringify(expected,null,2)+'\n',{flag:'wx',mode:0o600});
   records.push({actor,file,rows:Object.values(expected.expectedRows).reduce((n,x)=>n+x.length,0)});
  }
  const plan={schemaVersion:1,projectRef:STAGING_REF,status:'PREPARED_OFFLINE_NOT_RUN',fixture:'a17-listed-records-v1',records,
   hostedSeedCreated:false,liveExecutable:false,expectedRowsAreLogical:true,
   schemaObservation:{status:'INSTALLED_AND_METADATA_VERIFIED',observedAtUtc:'2026-12-12T04:47:13.696283Z',
    evidence:'tests/subscriptions/evidence/A17-SCHEMA-DEPLOYMENT-2026-12-11.json',currentAuthorization:false},
   hostedFixturePreparation:{status:'PREPARED_OFFLINE_NOT_APPLIED',runbook:'tests/subscriptions/STAGING-EXPORT-HOSTED.md'},
   blockers:['fresh_hosted_preflight_before_fixture_operation','provider_created_disposable_users_required','actual_fixture_configuration_and_seed_required',
    'genuine_ABC_sessions_required','V2_signed_device_build_required','full_account_scope_open'],
   requiredActors:['A_owned_household','B_unrelated_household','C_adult_member_not_household_owner'],
   requiredChecks:['all_20_categories','over_provider_row_cap','profile_language_and_guide','cross_account_direct_reads',
    'shared_adult_scope','partial_read_failure','signout','account_switch','source_and_project_identity',
    'english_save_and_reopen','spanish_save_and_reopen','share_cancel_and_retry','cache_lifecycle','release_controls_disabled'],
   automaticWorkflow:false,productionAccess:false,cleanup:'manual_only_no_deletion_commands',fullA17Pass:false};
  writeFileSync(resolve(out,'a17-review-packet.json'),JSON.stringify(plan,null,2)+'\n',{flag:'wx',mode:0o600});
  return {status:plan.status,files:3,liveExecutable:false,fullA17Pass:false};
 }catch{throw Error('staging_export_packet_invalid');}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{if(process.argv.length!==3)throw Error('invalid');console.log(JSON.stringify(prepareExportPacket(process.argv[2])));}
 catch{console.error('staging_export_packet_blocked');process.exitCode=1;}
}
