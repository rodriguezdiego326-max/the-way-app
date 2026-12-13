import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {ROOT} from './privacy-data-inventory.mjs';
import {loadReview,verifyReview,retainedV5,requireFullCompletion,PATHS} from './verify-a17-v5-review.mjs';
const read=p=>readFileSync(resolve(ROOT,p),'utf8');
const pristine=loadReview();
test('v5 review recognizes bounded evidence without turning proposals into release approval',()=>{
 const r=verifyReview();assert.equal(r.counts.exportCategories,62);assert.equal(r.counts.allowedFields,488);
 assert.equal(r.counts.remainingRelationsReviewed,89);assert.equal(r.counts.remainingSubjectImplementationRelations,75);
 assert.equal(r.counts.nonRelationalStoresReviewed,6);assert.equal(r.counts.retentionApprovalsOpen,15);
 assert.equal(r.retainedQualification.build,308);assert.equal(r.newBuilds,0);assert.equal(r.dataMutations,0);
 assert.throws(()=>requireFullCompletion(r),/full_A17_remains_open/);
});
const mutations=[
 ['missing relation',x=>x.relations.relations.pop()],
 ['duplicate relation',x=>x.relations.relations.push(x.relations.relations[0])],
 ['unreviewed relation',x=>x.relations.relations[0].reviewStatus='pending'],
 ['invented implemented projection',x=>x.relations.relations[0].implementationStatus='implemented'],
 ['hosted/source confusion',x=>x.relations.relations[0].hostedInV2=!x.relations.relations[0].hostedInV2],
 ['wrong retention scope',x=>x.relations.relations[0].retentionScope='global'],
 ['invitation credential leak',x=>x.relations.relations[0].proposedFields.push('invite_code')],
 ['provider credential leak',x=>x.relations.relations[0].proposedFields.push('stream_key')],
 ['raw config leak',x=>x.relations.relations[0].proposedFields.push('config')],
 ['missing source binding',x=>x.relations.relations[0].sourceIdentity={}],
 ['source drift',x=>{const p=Object.keys(x.relations.relations[0].sourceIdentity)[0];x.relations.relations[0].sourceIdentity[p]='0'.repeat(64);}],
 ['missing reference contributor review',x=>x.relations.referenceAttributionReview.pop()],
 ['missing store',x=>x.stores.stores.pop()],
 ['invented provider verification',x=>x.stores.providerConfigurationVerified=true],
 ['missing retention proposal',x=>x.proposals.decisions.pop()],
 ['duplicate retention scope',x=>x.proposals.decisions[0].scope=x.proposals.decisions[1].scope],
 ['fabricated policy approval',x=>x.proposals.decisions[0].approvalStatus='approved'],
 ['fabricated schedule',x=>x.proposals.decisions[0].approvedSchedule={days:30}],
 ['fabricated disposal proof',x=>x.proposals.decisions[0].disposalVerification={pass:true}],
 ['silently enabled purge',x=>x.proposals.automaticPurgeEnabled=true],
 ['blank period',x=>x.proposals.decisions[0].proposedPeriod=''],
 ['erased release gap',x=>x.relations.releaseReady=true],
 ['query identity drift',x=>x.catalog.querySha256='0'.repeat(64)],
 ['new unreviewed deployed table',x=>x.catalog.tables.push({...x.catalog.tables[0],table:'new_subject_data'})],
 ['billing anonymous RPC execution',x=>x.catalog.functions.find(f=>f.name==='export_my_billing_records_v1').anonymous_execute=true],
 ['billing RPC body drift',x=>x.catalog.functions.find(f=>f.name==='export_my_billing_records_v1').body_sha256='0'.repeat(64)],
 ['billing RPC overload',x=>x.catalog.functions.push({...x.catalog.functions.find(f=>f.name==='export_my_billing_records_v1'),argument_count:1})],
 ['raw billing table access',x=>x.catalog.tables.find(t=>t.schema==='billing_candidate'&&t.table==='lineages').direct_privileges.authenticated=true],
];
for(const [name,mutate] of mutations)test('rejects '+name,()=>{const x=structuredClone(pristine);mutate(x);assert.throws(()=>verifyReview(x));});
for(const path of [PATHS.evidence,'tests/subscriptions/evidence/A17-V5-BUILD308-DEVICE-QUALIFICATION-2026-12-12.json','src/lib/dataExportBilling.ts'])test('rejects changed retained bytes: '+path,()=>{assert.throws(()=>retainedV5(p=>p===path?read(p)+'\n':read(p)));});
