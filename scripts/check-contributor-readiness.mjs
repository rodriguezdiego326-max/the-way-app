// Offline metadata/provenance preflight. Never exports rows or infers account ownership.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const relations=['public.library_sources','public.source_batches','public.source_chunks','public.sources'];
export function contributorReadiness(catalog,ledger,read=path=>readFileSync(path)) {
 assert.equal(catalog.projectRef,'axlfbhiedcrefyffmfvs');
 assert.equal(catalog.readOnly,true);
 assert.equal(catalog.rows.length,4);
 assert.deepEqual(catalog.rows.map(x=>x.relation).sort(),relations.map(x=>x.slice(7)));
 const reviews=ledger.referenceAttributionReview.filter(x=>relations.includes(x.relation));
 assert.equal(reviews.length,4);
 const results=relations.map(relation=>{
  const review=reviews.find(x=>x.relation===relation);assert.ok(review);
  assert.equal(review.disposition,'contributor_resolution_required');
  assert.ok(Object.keys(review.sourceIdentity).length>0);
  for(const [path,hash] of Object.entries(review.sourceIdentity)) {
   assert.ok(path.startsWith('supabase/migrations/')&&!path.split('/').includes('..'));
   assert.equal(createHash('sha256').update(read(path)).digest('hex'),hash,'Reviewed source changed');
  }
  const row=catalog.rows.find(x=>'public.'+x.relation===relation);
  assert.equal(typeof row.deployed,'boolean');assert.ok(Array.isArray(row.columns));
  assert.ok(Number.isFinite(Date.parse(row.observed_at_utc)));
  if(!row.deployed)assert.equal(row.columns.length,0);
  return {relation,deployed:row.deployed,status:row.deployed?'PROVENANCE_IMPLEMENTATION_REQUIRED':'TARGET_SCHEMA_AND_PROVENANCE_REQUIRED',automaticExportAllowed:false};
 });
 return {status:'CONTRIBUTOR_PREFLIGHT_COMPLETE_CASES_OPEN',results,openCases:4,fullA17Pass:false,releaseReady:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 assert.equal(process.argv.length,3);
 console.log(JSON.stringify(contributorReadiness(JSON.parse(readFileSync(process.argv[2])),JSON.parse(readFileSync('tests/subscriptions/staging-export/remaining-relation-review-v5.json'))),null,2));
}
