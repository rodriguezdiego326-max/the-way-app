// Logical fixture/expected download only. No SQL, Auth user or hosted seed is created.
import {readFileSync} from 'node:fs';
import {sha256,ROOT,STAGING_REF} from '../../../scripts/privacy-data-inventory.mjs';
import {id,A,B,FA,FB,ownership} from '../data-export-fixture.mjs';

export const FIXTURE_ID='a17-listed-records-v1';
const fields={memories:'content',prayers:'title',walk_reflections:'body',ask_conversations:'title',ask_messages:'body',
 family_profiles:'family_name',family_members:'nickname',family_walks:'topic',family_prayers:'title',reach_people:'nickname',
 reach_conversations:'user_reflection',sermon_notes:'notes',legacy_events:'title',legacy_life_seasons:'title',legacy_letters:'body',
 legacy_milestones:'title',legacy_testimony:'before_christ',legacy_scripture_refs:'why_it_mattered',legacy_year_reviews:'growth_summary'};
export function buildSyntheticFixture(actorLabel='A'){
 if(!['A','B'].includes(actorLabel))throw Error('synthetic_fixture_invalid');
 const own=actorLabel==='A'?A:B,rows={},expectedRows={};
 for(const [table,ownerColumn] of Object.entries(ownership)){
  const all=[];
  for(const [actor,label,family] of [[A,'A',FA],[B,'B',FB]]){
   const count=table==='memories'&&label==='A'?1005:1;
   for(let index=0;index<count;index++){
    const recordId=table==='profiles'?actor:table==='family_profiles'?family:id((label==='A'?10000:20000)+index);
    const payload=table==='profiles'?{display_name:'Synthetic '+label,app_language:label==='A'?'en':'es',guide_completed_at:'2026-12-11T12:00:00Z'}:
     {id:recordId,[fields[table]]:'A17_'+label+'_'+table+'_'+index};
    if(ownerColumn==='family_profile_id')payload.family_profile_id=family;
    const raw={...payload,id:recordId,[ownerColumn]:ownerColumn==='family_profile_id'?family:actor,
     internal_payload:'A17_PRIVATE_SYNTHETIC_CANARY',access_token:'A17_PRIVATE_SYNTHETIC_CANARY'};
    all.push(raw);
    if(actor===own)(expectedRows[table==='profiles'?'profile':table]??=[]).push(payload);
   }
  }
  rows[table]=all;
 }
 const expected={schemaVersion:1,fixtureId:FIXTURE_ID,projectRef:STAGING_REF,actorLabel,
  collectorSha256:sha256(readFileSync(ROOT+'/src/lib/dataExport.ts')),
  sanitizerSha256:sha256(readFileSync(ROOT+'/src/lib/dataExportSanitizer.ts')),
  provenance:'logical_synthetic_fixture_not_hosted_seed',expectedRows};
 return {actor:own,rows,expected};
}
