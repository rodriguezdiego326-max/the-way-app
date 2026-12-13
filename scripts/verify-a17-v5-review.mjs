// Offline, source-bound engineering review. It performs no provider calls or cleanup.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT,sha256} from './privacy-data-inventory.mjs';
import {buildCurrentCoverage,staticConstant} from './verify-a17-coverage.mjs';
import {projections,buildBillingProjection} from '../tests/subscriptions/staging-export/billing/projection.mjs';
export const PATHS={
 catalog:'tests/subscriptions/evidence/A17-V5-COVERAGE-CATALOG-2026-12-12.json',
 policy:'tests/subscriptions/staging-export/privacy-inventory-policy.json',
 retention:'tests/subscriptions/staging-export/retention-decision-register.json',
 relations:'tests/subscriptions/staging-export/remaining-relation-review-v5.json',
 stores:'tests/subscriptions/staging-export/nonrelational-review-v5.json',
 proposals:'tests/subscriptions/staging-export/retention-proposals-v5.json',
 evidence:'tests/subscriptions/staging-export/v5-reviewed-evidence.json',
};
const read=p=>readFileSync(resolve(ROOT,p),'utf8');
const digest='2f8040748e1737136ed97fb896070514e91f99adfe4eadc50b2626025d630d5e';
const base='tests/subscriptions/evidence/';
const canonical=x=>JSON.stringify(x&&typeof x==='object'?Array.isArray(x)?x.map(v=>JSON.parse(canonical(v))):Object.fromEntries(Object.keys(x).sort().map(k=>[k,JSON.parse(canonical(x[k]))])):x);
const same=(a,b)=>assert.equal(canonical(a),canonical(b));
const unique=values=>assert.equal(new Set(values).size,values.length);
const nonempty=x=>assert.ok(typeof x==='string'&&x.trim().length>=8);
function sourceLock(lock,reader){
 assert.ok(lock&&Object.keys(lock).length>0);
 for(const [p,h] of Object.entries(lock)){
  assert.ok(!p.startsWith('/')&&!p.split('/').includes('..'));
  assert.match(h,/^[a-f0-9]{64}$/);assert.equal(sha256(reader(p)),h,'review_source_changed:'+p);
 }
}
export function retainedV5(reader=read){
 const raw=reader(PATHS.evidence);assert.equal(sha256(raw),digest,'review_manifest_changed');
 const lock=JSON.parse(raw);sourceLock(lock.sourceIdentity,reader);sourceLock(lock.evidence,reader);
 const get=name=>JSON.parse(reader(base+name+'-2026-12-12.json'));
 const hosted=get('A17-BILLING-QUALIFICATION'),run=get('A17-BILLING-CLIENT-RUN113');
 const signed=get('A17-V5-SIGNED-BUILD308-RECEIPT'),independent=get('A17-V5-SIGNED-BUILD308-INDEPENDENT');
 const delivery=get('A17-V5-BUILD308-DELIVERY'),device=get('A17-V5-BUILD308-DEVICE-QUALIFICATION');
 assert.equal(run.cases.length,23);assert.ok(run.cases.every(c=>c.pass===true));
 assert.equal(hosted.exportScope.categories,62);assert.equal(hosted.exportScope.allowedFields,488);
 for(const r of [signed,independent,delivery,device]){assert.equal(r.sourceCommit,lock.sourceCommit);assert.equal(r.ipaSha256,device.ipaSha256);}
 assert.equal(device.qualifiedHostedSource,hosted.qualifiedSourceCommit);assert.equal(device.app.build,'308');
 assert.equal(device.status,'PASS_BOUNDED_V5_EXPORT_AND_CONTROLLED_CACHE_SEQUENCE');
 assert.equal(delivery.status,'OWNER_ONLY_TESTFLIGHT_DELIVERED');assert.equal(delivery.audience.testerCount,1);
 assert.equal(device.exports.length,3);same(device.exports.map(x=>x.actorLabel),['A','B','C']);
 assert.ok(device.exports.every(x=>x.validator.categories===62&&x.validator.status==='SYNTHETIC_ARTIFACT_MATCH'));
 assert.equal(device.controlledCache.observations.length,2);assert.ok(device.controlledCache.observations.every(x=>x.before===2&&x.after===0&&x.cacheControlPreserved&&x.documentControlPreserved));
 assert.equal(device.ownerReportedChecks.finishCheckAndSignedOut,'PASS');assert.equal(device.independentFinalServerCheck.inventory.sessions,0);
 assert.equal(device.bounds.fullA17Pass,false);assert.equal(device.bounds.productionReleaseReady,false);
 return {status:'RETAINED_BOUNDED_V5_EVIDENCE_RECOGNIZED',sourceCommit:lock.sourceCommit,manifestSha256:digest,
  hostedChecks:23,exportFiles:3,controlledCacheObservations:2,build:308,ownerOnlyDeliveryRecognized:true,
  historicalFinalSessionObservation:device.independentFinalServerCheck.inventory,
  newHostedRuns:0,newDeviceRuns:0,cryptographicDeviceAttestation:false,fullA17Pass:false,releaseReady:false};
}
export function loadReview(reader=read){return Object.fromEntries(Object.entries(PATHS).filter(([k])=>k!=='evidence').map(([k,p])=>[k,JSON.parse(reader(p))]));}
export function verifyReview(input=loadReview(),reader=read){
 const {catalog,policy,retention,relations,stores,proposals}=input;
 const qualified=retainedV5(reader);
 assert.equal(catalog.querySha256,sha256(reader(catalog.queryPath)));
 const v4=buildCurrentCoverage(catalog,policy,retention,{readSource:reader,readEvidence:reader});
 assert.deepEqual(v4.coverage.catalogBlockers,[],'base_catalog_invalid');
 // Metadata equivalence to the reviewed pre-v5 shape; adding the read-only billing RPC did not change tables.
 const historical=JSON.parse(reader(base+'A17-V4-COVERAGE-CATALOG-2026-12-12.json'));
 const byName=t=>t.schema+'.'+t.table;
 unique(catalog.tables.map(byName));same(catalog.tables.map(byName).sort(),historical.tables.map(byName).sort());
 for(const t of catalog.tables)same(t,historical.tables.find(x=>byName(x)===byName(t)));
 const billingFields=staticConstant(reader('src/lib/dataExportBilling.ts'),'BILLING_EXPORT_FIELDS');
 same(Object.keys(billingFields).sort(),Object.keys(projections).sort());
 for(const [category,p] of Object.entries(projections))same(Object.keys(billingFields[category]).sort(),Object.keys(p.fields).sort());
 assert.equal(Object.keys(billingFields).length,12);assert.equal(Object.values(billingFields).reduce((n,x)=>n+Object.keys(x).length,0),46);
 const f=catalog.functions.filter(f=>f.schema==='public'&&f.name==='export_my_billing_records_v1');assert.equal(f.length,1);
 const expected={argument_count:0,argument_types:'',return_type:'jsonb',returns_set:false,owner:'postgres',language:'plpgsql',volatility:'s',security_definer:true,configuration:['search_path=""'],public_execute:false,anonymous_execute:false,authenticated_execute:true,service_execute:false,authenticated_schema_usage:true,body_sha256:sha256(buildBillingProjection().split(' AS $$')[1].split('$$;')[0])};
 for(const [k,v] of Object.entries(expected))same(f[0][k],v);
 assert.equal(catalog.functions.length,6);
 const target=v4.remainingProjectionReview.filter(x=>x.group!=='billing_subject_records').map(x=>x.relation).sort();
 unique(relations.relations.map(x=>x.relation));same(relations.relations.map(x=>x.relation).sort(),target);assert.equal(target.length,89);
 const outcomes=['requester_projection','restricted_subject_summary','subject_resolution_required','operational_exclusion'];
 for(const r of relations.relations){
  assert.ok(outcomes.includes(r.disposition));assert.equal(r.reviewStatus,'engineering_disposition_complete');
  assert.equal(r.implementationStatus,'not_added_to_build308_export');
  const inventory=v4.relations.find(x=>x.relation===r.relation);assert.equal(r.group,inventory.group);assert.equal(r.hostedInV2,inventory.hostedInV2);assert.equal(r.retentionScope,'relation_group:'+r.group);
  for(const k of ['subjectRule','exclusions','lifecycleReview'])nonempty(r[k]);
  unique(r.proposedFields);assert.ok(Array.isArray(r.proposedFields));
  if(r.disposition==='operational_exclusion')assert.equal(r.proposedFields.length,0);else assert.ok(r.proposedFields.length>0);
  for(const field of r.proposedFields)assert.ok(!/^(password|token|token_hash|access_token|refresh_token|invite_code|stream_key|signed_payload_hash|session_id|address_hash|config|session)$/.test(field),'secret_field_in_proposal');
  sourceLock(r.sourceIdentity,reader);
 }
 unique(relations.referenceAttributionReview.map(r=>r.relation));same(relations.referenceAttributionReview.map(r=>r.relation).sort(),[...policy.relationGroups.reference_content.relations].sort());
 for(const r of relations.referenceAttributionReview){nonempty(r.decision);sourceLock(r.sourceIdentity,reader);assert.equal(r.reviewStatus,'engineering_disposition_complete');assert.ok(['reference_content_exclusion','contributor_resolution_required'].includes(r.disposition));}
 unique(stores.stores.map(s=>s.id));same(stores.stores.map(s=>s.id).sort(),policy.nonRelationalStores.map(s=>s.id).sort());
 for(const s of stores.stores){assert.equal(s.reviewStatus,'engineering_disposition_complete');assert.equal(s.implementationStatus,'remaining_actions_open');sourceLock(s.sourceIdentity,reader);for(const k of ['ownership','currentBehavior','proposedExport','exclude','retentionGap','nextVerification'])nonempty(s[k]);}
 assert.equal(stores.providerConfigurationVerified,false);assert.equal(stores.newRetentionAutomationEnabled,false);assert.equal(stores.releaseReady,false);
 assert.equal(proposals.status,'ENGINEERING_PROPOSALS_NOT_APPROVED_POLICY');assert.equal(proposals.automaticPurgeEnabled,false);assert.equal(proposals.openApprovals,15);
 unique(proposals.decisions.map(x=>x.scope));same(proposals.decisions.map(x=>x.scope).sort(),retention.decisions.filter(x=>x.status==='open').map(x=>x.scope).sort());
 for(const p of proposals.decisions){assert.equal(p.reviewStatus,'engineering_proposal_complete');assert.equal(p.approvalStatus,'not_approved');for(const k of ['approvedSchedule','approvalEvidence','disposalVerification'])assert.equal(p[k],null);for(const k of ['purpose','proposedPeriod','trigger','exceptions','backupTreatment','disposalVerificationRequired','owner'])nonempty(p[k]);}
 for(const x of [relations,proposals]){assert.equal(x.releaseReady,false);assert.equal(x.fullA17Pass,false);}
 assert.equal(relations.automaticPurgeEnabled,false);assert.equal(relations.dataMutations,0);
 const counts=Object.fromEntries(outcomes.map(d=>[d,relations.relations.filter(r=>r.disposition===d).length]));
 const pending=relations.relations.filter(r=>r.disposition!=='operational_exclusion');
 const reviewPaths=[PATHS.relations,PATHS.stores,PATHS.proposals,PATHS.catalog,PATHS.evidence];
 return {schemaVersion:5,status:'ENGINEERING_REVIEW_COMPLETE_IMPLEMENTATION_AND_APPROVAL_OPEN',projectRef:catalog.projectRef,catalogObservedAtUtc:catalog.observed_at_utc,
  counts:{inventoriedRelations:v4.counts.relations,sourceFiles:v4.sources.length,hostedRelations:catalog.tables.length,exportCategories:62,allowedFields:488,
   billingRelationsPreviouslyReviewed:14,remainingRelationsReviewed:89,reviewedRelationsHosted:relations.relations.filter(r=>r.hostedInV2).length,unreviewedRemainingRelations:0,
   ...counts,remainingSubjectImplementationRelations:pending.length,referenceAttributionReviewed:14,contributorResolutionActions:relations.referenceAttributionReview.filter(x=>x.disposition==='contributor_resolution_required').length,
   nonRelationalStoresReviewed:stores.stores.length,retentionProposals:proposals.decisions.length,retentionApprovalsOpen:15},
  currentCatalogChecks:'PASS_METADATA_ONLY',retainedQualification:qualified,
  exportCategories:[...v4.coverage.categories.map(c=>({category:c.category,relation:c.table,fields:c.allowedFields})),...Object.entries(projections).map(([category,p])=>({category,relation:'billing_candidate.'+p.relation,fields:Object.keys(p.fields)}))],
  reviewIdentity:Object.fromEntries(reviewPaths.map(p=>[p,sha256(reader(p))])),
  auditIdentity:Object.fromEntries(['scripts/verify-a17-v5-review.mjs','scripts/test-a17-v5-review.mjs','scripts/test-a17-coverage.mjs','scripts/privacy-data-inventory.mjs'].map(p=>[p,sha256(reader(p))])),
  remainingImplementation:pending.map(r=>({relation:r.relation,action:r.disposition,hostedInV2:r.hostedInV2})),
  completionBlockers:['75_relation_subject_responses_not_implemented_or_resolved','4_reference_contributor_resolution_actions','6_nonrelational_scopes_need_implementation_or_provider_evidence','15_retention_schedules_unapproved_and_disposal_unverified','production_scope_not_observed','full_account_hosted_and_device_qualification'],
  automaticPurgeEnabled:false,newHostedRuns:0,newBuilds:0,dataMutations:0,fullA17Pass:false,releaseReady:false};
}
export function requireFullCompletion(report){assert.equal(report.releaseReady,true,'full_A17_remains_open');assert.deepEqual(report.completionBlockers,[]);}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const out=resolve(process.argv[2]??'out/a17-v5-coverage-review.json');assert.ok(!relative(ROOT,out).startsWith('..'));
  const report=verifyReview();writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:report.status,...report.counts,releaseReady:false}));
  if(process.argv.includes('--require-complete'))requireFullCompletion(report);
 }catch(e){console.error(e.message);process.exitCode=1;}
}
