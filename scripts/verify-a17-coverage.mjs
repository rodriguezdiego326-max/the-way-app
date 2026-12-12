// Read-only source/catalog assessment. This cannot approve retention or deploy a purge.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {ROOT,STAGING_REF,exportFields,assessCatalog,buildInventory,sha256} from './privacy-data-inventory.mjs';

const read=p=>readFileSync(resolve(ROOT,p),'utf8');
const identifier=/^[a-z][a-z0-9_]*$/;
const types=new Set(['text','number','boolean','coaching','uuids']);
const excludedGroups=new Set(['reference_content','absent_diagnostic_probe','offline_fixture','billing_control']);
const noSubjectDecisionGroups=new Set(['absent_diagnostic_probe','offline_fixture','billing_control']);
export const SOURCE_PATHS=['src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','tests/subscriptions/staging-export/personal/projection-contract.json'];
const requireThat=(ok,reason)=>{if(!ok)throw Error(reason);};

// Parse only static literals; never evaluate application code to build an audit.
export function staticConstant(source,name){
 const ast=ts.createSourceFile('source.ts',source,ts.ScriptTarget.Latest,true),matches=[];
 const value=n=>{
  if(ts.isAsExpression(n)||ts.isParenthesizedExpression(n))return value(n.expression);
  if(ts.isStringLiteral(n))return n.text;
  if(ts.isArrayLiteralExpression(n))return n.elements.map(value);
  if(ts.isObjectLiteralExpression(n)){
   const result=Object.create(null);
   for(const p of n.properties){
    requireThat(ts.isPropertyAssignment(p)&&(ts.isIdentifier(p.name)||ts.isStringLiteral(p.name)),'coverage_nonliteral_contract');
    const key=p.name.text;requireThat(!Object.hasOwn(result,key),'coverage_duplicate_field');result[key]=value(p.initializer);
   }
   return result;
  }
  throw Error('coverage_nonliteral_contract');
 };
 function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)===name)matches.push(value(n.initializer));ts.forEachChild(n,visit);}
 visit(ast);requireThat(matches.length===1,'coverage_missing_or_duplicate_constant');return JSON.parse(JSON.stringify(matches[0]));
}

export function currentContract(readSource=read){
 const collector=readSource(SOURCE_PATHS[0]),fields=exportFields(readSource(SOURCE_PATHS[1]));
 const personal=staticConstant(readSource(SOURCE_PATHS[2]),'PERSONAL_EXPORT_SPECS');
 const reviewed=JSON.parse(readSource(SOURCE_PATHS[3]));
 requireThat(reviewed.schemaVersion===1,'coverage_projection_contract_invalid');
 assert.deepEqual(personal,reviewed.categories,'coverage_projection_contract_drift');
 const groups={user_id:staticConstant(collector,'USER_TABLES'),profile_id:staticConstant(collector,'PROFILE_TABLES'),family_profile_id:staticConstant(collector,'FAMILY_TABLES')};
 const descriptors={};
 for(const [category,allowedFields] of Object.entries(fields)){
  const table=category==='profile'?'profiles':category;
  const owners=Object.entries(groups).filter(([,tables])=>tables.includes(table)).map(([owner])=>owner);
  const ownerColumn=category==='profile'||category==='family_profiles'?'id':owners[0];
  requireThat(ownerColumn&&(owners.length===1||['profile','family_profiles'].includes(category)),'coverage_owner_unmapped');
  descriptors[category]={table,ownerColumn,stableKey:'id',allowedFields,selectedFields:null,
   requiredUuidFields:[...new Set([ownerColumn,'id',...(category==='family_profiles'?['profile_id']:[])])],
   scope:category==='family_profiles'||ownerColumn==='family_profile_id'?'current_owner_or_adult_household':'requester'};
 }
 for(const [table,spec] of Object.entries(personal)){
  requireThat(identifier.test(table)&&!Object.hasOwn(descriptors,table)&&identifier.test(spec.owner)&&identifier.test(spec.key),'coverage_personal_spec_invalid');
  requireThat(Object.keys(spec.fields).length>0&&Object.entries(spec.fields).every(([k,v])=>identifier.test(k)&&types.has(v)),'coverage_personal_spec_invalid');
  const allowedFields=Object.keys(spec.fields),selectedFields=[...new Set([spec.key,spec.owner,...allowedFields])];
  fields[table]=allowedFields;descriptors[table]={table,ownerColumn:spec.owner,stableKey:spec.key,allowedFields,selectedFields,columnProjectionEnforced:true,
   requiredUuidFields:[...new Set([spec.owner,spec.key])],scope:spec.owner==='family_profile_id'?'current_owner_or_adult_household':'requester',...(spec.parent?{parent:spec.parent}:{})};
 }
 for(const spec of Object.values(descriptors))if(spec.parent){
  const [foreignKey,parentTable,parentKey]=spec.parent;
  requireThat(spec.parent.length===3&&spec.allowedFields.includes(foreignKey)&&descriptors[parentTable]?.allowedFields.includes(parentKey),'coverage_parent_unmapped');
 }
 requireThat(Object.keys(descriptors).length===48,'coverage_category_count_changed_requires_review');
 const accessPrerequisite={family_account_memberships:{table:'family_account_memberships',ownerColumn:'profile_id',stableKey:'id',
  allowedFields:['id','profile_id','family_profile_id','role'],selectedFields:['id','profile_id','family_profile_id','role'],
  requiredUuidFields:['id','profile_id','family_profile_id'],scope:'self_membership_access_only',exported:false}};
 return {version:3,fields,descriptors,accessPrerequisite,sourceIdentity:Object.fromEntries(SOURCE_PATHS.map(p=>[p,sha256(readSource(p))]))};
}

export function validateRetentionLedger(policy,ledger){
 requireThat(ledger?.schemaVersion===1&&ledger.status==='engineering_decision_register_not_approved_policy'&&ledger.automaticPurgeEnabled===false,'retention_ledger_invalid');
 requireThat(Array.isArray(ledger.decisions),'retention_ledger_invalid');
 const scopes=[...Object.keys(policy.relationGroups).map(x=>'relation_group:'+x),...policy.nonRelationalStores.map(x=>'store:'+x.id)].sort();
 const actual=ledger.decisions.map(d=>d.scope).sort();
 requireThat(new Set(actual).size===actual.length&&JSON.stringify(scopes)===JSON.stringify(actual),'retention_scope_missing_or_duplicate');
 for(const d of ledger.decisions){
  requireThat(typeof d.purpose==='string'&&d.purpose.length>15&&typeof d.exportAction==='string'&&d.exportAction.length>15,'retention_decision_incomplete');
  requireThat(['open','not_applicable_to_account_export'].includes(d.status),'retention_unverified_approval');
  requireThat(d.approvedSchedule===null&&d.approvalEvidence===null&&d.disposalVerification===null,'retention_unverified_approval');
  if(d.status==='not_applicable_to_account_export'){
   requireThat(d.scope.startsWith('relation_group:')&&noSubjectDecisionGroups.has(d.scope.split(':')[1]),'retention_unreviewed_exclusion');
  }else requireThat(Array.isArray(d.requiredEvidence)&&d.requiredEvidence.length>0&&d.requiredEvidence.every(x=>typeof x==='string'&&x.length>10),'retention_decision_incomplete');
 }
 return {status:'DECISION_REGISTER_VALID_RETENTION_OPEN',openDecisions:ledger.decisions.filter(d=>d.status==='open').map(d=>d.scope),approvedScheduleCount:0,automaticPurgeEnabled:false};
}

export function buildCurrentCoverage(catalog,policy,ledger,{readSource=read}={}){
 requireThat(catalog?.projectRef===STAGING_REF&&catalog.columnPrivilegesObserved===true&&Array.isArray(catalog.tables),'coverage_column_privileges_required');
 requireThat(catalog.tables.every(t=>Array.isArray(t.columns)&&t.columns.every(c=>typeof c.anon_select==='boolean'&&typeof c.authenticated_select==='boolean')),'coverage_column_privileges_required');
 const contract=currentContract(readSource);
 const inventory=buildInventory(catalog,policy,contract);
 const retention=validateRetentionLedger(policy,ledger);
 const prerequisite=assessCatalog(catalog,Object.fromEntries(Object.entries(contract.accessPrerequisite).map(([k,s])=>[k,s.allowedFields])),contract.accessPrerequisite);
 const exported=inventory.relations.filter(r=>r.exportedCategory);
 requireThat(exported.length===48,'coverage_export_relation_missing');
 const expectedGroups=new Set(['current_export','personal_export_v3']);
 requireThat(exported.every(r=>expectedGroups.has(r.group)),'coverage_policy_export_mismatch');
 requireThat(inventory.relations.filter(r=>expectedGroups.has(r.group)).length===48,'coverage_policy_export_mismatch');
 const categories=inventory.coverage.categories.map(c=>({...c,scope:contract.descriptors[c.category].scope,
  selectedFields:contract.descriptors[c.category].selectedFields,parent:contract.descriptors[c.category].parent??null}));
 const accessNames=new Set(Object.keys(contract.accessPrerequisite).map(n=>'public.'+n));
 const pending=inventory.relations.filter(r=>!r.exportedCategory&&!excludedGroups.has(r.group));
 const omitted=inventory.relations.filter(r=>!r.exportedCategory&&excludedGroups.has(r.group));
 const catalogBlockers=[...categories,...prerequisite.categories].flatMap(c=>c.blockers.map(reason=>c.table+':'+reason));
 return {...inventory,schemaVersion:3,purpose:'current_export_coverage_and_open_retention_decisions',exportVersion:3,sourceIdentity:contract.sourceIdentity,
  coverage:{...inventory.coverage,categories,accessPrerequisites:prerequisite.categories,catalogPrerequisitesSatisfied:catalogBlockers.length===0,catalogBlockers,
   qualificationEvidence:'THIS_TOOL_READS_METADATA_ONLY',fullAccountExport:false},
  relations:inventory.relations.map(r=>({...r,disposition:r.exportedCategory?'exported_category':accessNames.has(r.relation)?'access_prerequisite_not_exported':excludedGroups.has(r.group)?'reference_control_or_test':'projection_review_required'})),
  remainingProjectionReview:pending.map(r=>({relation:r.relation,group:r.group,hostedInV2:r.hostedInV2,accessPrerequisite:accessNames.has(r.relation)})),
  counts:{...inventory.counts,exportCategories:categories.length,exportFields:categories.reduce((n,c)=>n+c.allowedFields.length,0),accessPrerequisites:prerequisite.categories.length,
   unexportedProjectionReviewRelations:pending.length,referenceControlOrTestRelations:omitted.length,openNonRelationalStores:policy.nonRelationalStores.length},
  retention:{...retention,ledgerSha256:sha256(JSON.stringify(ledger)),decisions:ledger.decisions},
  completionBlockers:[...catalogBlockers,...pending.map(r=>'projection_review:'+r.relation),...retention.openDecisions.map(s=>'retention:'+s),
   'physical_iphone_cache_inspection','external_processor_inventory','full_account_hosted_and_device_qualification'],
  overallQualification:'BLOCKED',releaseReady:false};
}

export function requireComplete(report){
 requireThat(Array.isArray(report.completionBlockers)&&report.completionBlockers.length===0&&report.overallQualification==='PASS'&&report.releaseReady===true,'a17_coverage_or_retention_incomplete');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const args=process.argv.slice(2),strict=args.at(-1)==='--require-complete';if(strict)args.pop();
  requireThat(args.length===4,'usage');
  const [catalog,policy,ledger]=args.slice(0,3).map(p=>JSON.parse(readFileSync(p,'utf8'))),out=resolve(args[3]);
  requireThat(!relative(ROOT,out).startsWith('..'),'output_outside_repository');
  const report=buildCurrentCoverage(catalog,policy,ledger);writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({status:'CURRENT_A17_INVENTORY_PREPARED',...report.counts,catalogPrerequisitesSatisfied:report.coverage.catalogPrerequisitesSatisfied,openRetentionDecisions:report.retention.openDecisions.length,qualification:'BLOCKED'}));
  if(strict)requireComplete(report);
 }catch{console.error('a17_coverage_or_retention_incomplete');process.exitCode=1;}
}
