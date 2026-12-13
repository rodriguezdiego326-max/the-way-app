// Offline source inventory only. Never connects to Auth, a database or a workflow.
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import ts from 'typescript';

export const STAGING_REF='axlfbhiedcrefyffmfvs';
export const ROOT=fileURLToPath(new URL('..',import.meta.url));
export const sha256=value=>createHash('sha256').update(value).digest('hex');
const read=path=>readFileSync(resolve(ROOT,path),'utf8');
const walk=dir=>readdirSync(resolve(ROOT,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(dir+'/'+e.name):[dir+'/'+e.name]).sort();
const unwrap=n=>ts.isAsExpression(n)||ts.isParenthesizedExpression(n)?unwrap(n.expression):n;

export function exportFields(source=read('src/lib/dataExportSanitizer.ts')){
 const ast=ts.createSourceFile('sanitizer.ts',source,ts.ScriptTarget.Latest,true),result={};
 function visit(n){
  if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==='TABLE_COLUMNS'){
   const value=unwrap(n.initializer);
   if(!ts.isObjectLiteralExpression(value))throw Error('inventory_contract_invalid');
   for(const p of value.properties){
    if(!ts.isPropertyAssignment(p)||!ts.isArrayLiteralExpression(unwrap(p.initializer)))throw Error('inventory_contract_invalid');
    const key=ts.isIdentifier(p.name)||ts.isStringLiteral(p.name)?p.name.text:null;
    const list=unwrap(p.initializer).elements.map(x=>ts.isStringLiteral(x)?x.text:null);
    if(!key||list.includes(null)||new Set(list).size!==list.length)throw Error('inventory_contract_invalid');
    result[key]=list;
   }
  }
  ts.forEachChild(n,visit);
 }
 visit(ast);if(Object.keys(result).length!==20)throw Error('inventory_contract_invalid');return result;
}

// Remove comments and SQL string literals, retaining identifiers and dollar-body
// code. This records declarations, not the final migrated schema or dynamic DDL.
export function maskSql(source){
 const out=source.split('');let state='code',depth=0,escapeString=false;
 for(let i=0;i<source.length;i++){
  const c=source[i],next=source[i+1];
  const blank=()=>{if(c!=='\n')out[i]=' ';};
  if(state==='line'){blank();if(c==='\n')state='code';continue;}
  if(state==='block'){
   blank();if(c==='/'&&next==='*'){out[++i]=' ';depth++;}
   else if(c==='*'&&next==='/'){out[++i]=' ';if(--depth===0)state='code';}
   continue;
  }
  if(state==='string'){
   blank();if(c==="'"&&next==="'"){out[++i]=' ';}
   else if(c==="'")state='code';
   else if(escapeString&&c==='\\'&&next){out[++i]=' ';}
   continue;
  }
  if(c==='-'&&next==='-'){blank();out[++i]=' ';state='line';}
  else if(c==='/'&&next==='*'){blank();out[++i]=' ';state='block';depth=1;}
  else if(c==="'"){blank();state='string';escapeString=i>0&&/[eE]/.test(source[i-1])&&(i<2||!/[a-zA-Z0-9_$]/.test(source[i-2]));}
 }
 return out.join('');
}
export function declarations(source){
 const clean=maskSql(source),out=[];
 const pattern=/\bcreate\s+(?:or\s+replace\s+)?(?:unlogged\s+)?(table|(?:materialized\s+)?view)\s+(?:if\s+not\s+exists\s+)?((?:"?[a-z_][a-z0-9_]*"?\s*\.\s*)?"?[a-z_][a-z0-9_]*"?)/gi;
 for(const m of clean.matchAll(pattern)){
  const name=m[2].replace(/["\s]/g,'').toLowerCase();
  out.push({relation:name.includes('.')?name:'public.'+name,kind:m[1].toLowerCase(),line:clean.slice(0,m.index).split('\n').length});
 }
 return out;
}

export function clientReferences(source,path){
 const ast=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true),out=[];
 function visit(n){
  if(ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&['from','rpc','invoke'].includes(n.expression.name.text)){
   const receiver=n.expression.expression.getText(ast),arg=n.arguments[0];
   if(arg&&!['Array','Buffer'].includes(receiver)){
    const literal=ts.isStringLiteralLike(arg)?arg.text:null;
    // Store only source references and safe static API identifiers, never values.
    out.push({path,line:ast.getLineAndCharacterOfPosition(n.getStart(ast)).line+1,
     kind:n.expression.name.text==='from'?(receiver.includes('.storage')?'storage':'relation'):n.expression.name.text,
     name:literal&&/^[a-z][a-z0-9_-]*$/.test(literal)?literal:null,dynamic:!literal});
   }
  }
  ts.forEachChild(n,visit);
 }
 visit(ast);return out;
}

export function assessCatalog(catalog,fields=exportFields(),descriptors={}){
 if(catalog?.schemaVersion!==1||catalog.projectRef!==STAGING_REF||catalog.observation!=='catalog_metadata_only'||!Array.isArray(catalog.tables))throw Error('inventory_catalog_invalid');
 const keys=catalog.tables.map(t=>t.schema+'.'+t.table);
 if(new Set(keys).size!==keys.length)throw Error('inventory_catalog_invalid');
 const categories=Object.entries(fields).map(([category,allowedFields])=>{
  const table=category==='profile'?'profiles':category,t=catalog.tables.find(x=>x.schema==='public'&&x.table===table);
  const ownerColumn=descriptors[category]?.ownerColumn??(category==='profile'?'id':['memories','prayers','walk_reflections','ask_conversations','ask_messages','reach_people','reach_conversations'].includes(category)?'user_id':
   ['family_members','family_walks','family_prayers'].includes(category)?'family_profile_id':'profile_id');
  const stableKey=descriptors[category]?.stableKey??'id';
  const requiredUuidFields=descriptors[category]?.requiredUuidFields??[ownerColumn,stableKey];
  const selectedFields=descriptors[category]?.selectedFields??null;
  if(!t)return {category,table,ownerColumn,stableKey,allowedFields,present:false,blockers:['table_missing']};
  if(!Array.isArray(t.columns)||!Array.isArray(t.policies))throw Error('inventory_catalog_invalid');
  const blockers=[];
  if(t.kind!=='r'||t.rls!==true)blockers.push('table_rls_missing');
  if(t.anon_select!==false)blockers.push('anonymous_select');
  if(t.columns.some(c=>c.anon_select===true))blockers.push('anonymous_column_select');
  const viaRpc=descriptors[category]?.accessPath==='restricted_rpc';
  if(viaRpc){
   // These tables are deliberately inaccessible directly. Their separate RPC
   // body, actor helpers and EXECUTE grants are assessed by the v4 audit.
   if(t.owner!=='postgres'||t.force_rls!==false)blockers.push('rpc_table_authority_changed');
   if(t.authenticated_select!==false||t.columns.some(c=>c.authenticated_select===true)||
      !['anon','authenticated','service_role'].every(r=>t.direct_privileges?.[r]===false))blockers.push('rpc_raw_table_access');
   if(t.policies.length!==0)blockers.push('rpc_unexpected_table_policy');
   for(const fk of descriptors[category].requiredForeignKeys??[]){
    if(!t.foreign_keys?.some(actual=>Object.entries(fk).every(([k,v])=>actual[k]===v)))blockers.push('rpc_ownership_link_missing');
   }
  }
  const readColumns=selectedFields??(descriptors[category]?t.columns.map(c=>c.name):null);
  const columnAccess=readColumns?.every(name=>t.columns.some(c=>c.name===name&&c.authenticated_select===true));
  if(!viaRpc&&((t.authenticated_select!==true&&!columnAccess)||t.authenticated_schema_usage!==true))blockers.push('authenticated_read_grant_missing');
  if(descriptors[category]?.columnProjectionEnforced&&t.columns.some(c=>c.authenticated_select===true&&!selectedFields.includes(c.name)))blockers.push('unexpected_authenticated_column_access');
  if(!viaRpc&&!t.policies.some(p=>['r','*'].includes(p.command)&&p.roles?.some(r=>['authenticated','public'].includes(r))))blockers.push('select_policy_missing');
  if(!requiredUuidFields.every(name=>t.columns.some(c=>c.name===name&&c.type==='uuid'))||!isStableKey(t.primary_key,stableKey))blockers.push('owner_or_stable_key_missing');
  const missingFields=allowedFields.filter(c=>!t.columns.some(x=>x.name===c));
  if(missingFields.length)blockers.push('export_field_missing');
  if(selectedFields?.some(name=>!t.columns.some(c=>c.name===name)))blockers.push('selected_field_missing');
  const omittedColumns=t.columns.map(c=>c.name).filter(c=>!allowedFields.includes(c));
  return {category,table,ownerColumn,stableKey,allowedFields,present:true,missingFields,omittedColumns,blockers};
 });
 return {scope:'catalog_preparation_only',hostedQualification:'NOT_RUN',readyForLiveExport:false,
  // ACL/policy presence cannot prove an expression enforces the right actor.
  expressionSemanticsVerified:false,categories,missingTables:categories.filter(c=>!c.present).map(c=>c.table),
  blockers:[...new Set(categories.flatMap(c=>c.blockers)),'hosted_actor_isolation_not_verified','device_delivery_not_verified','full_account_scope_not_implemented']};
}

const isStableKey=(value,key)=>Array.isArray(value)&&value.length===1&&value[0]===key;

export function buildInventory(catalog,policy,{fields=exportFields(),descriptors={}}={}){
 const sqlFiles=[...walk('supabase/migrations').filter(p=>p.endsWith('.sql')),
  ...walk('tests/subscriptions').filter(p=>p.endsWith('.sql'))];
 const codeFiles=[...walk('src'),...walk('supabase/functions')].filter(p=>/\.(?:tsx?|mjs)$/.test(p));
 const sources=[],relations=new Map(),references=[];
 for(const path of sqlFiles){
  const source=read(path);sources.push({path,sha256:sha256(source),kind:path.startsWith('supabase/migrations/')?'migration':'offline_candidate_or_fixture'});
  for(const d of declarations(source)){
   if(!relations.has(d.relation))relations.set(d.relation,{relation:d.relation,declarations:[]});
   relations.get(d.relation).declarations.push({path,line:d.line,kind:d.kind});
  }
 }
 for(const path of codeFiles){const source=read(path);sources.push({path,sha256:sha256(source),kind:'application_or_edge'});references.push(...clientReferences(source,path));}
 const coverage=assessCatalog(catalog,fields,descriptors);
 for(const t of catalog.tables){const key=t.schema+'.'+t.table;if(!relations.has(key))relations.set(key,{relation:key,declarations:[]});}
 for(const ref of references.filter(r=>r.kind==='relation'&&r.name)){
  const key='public.'+ref.name;if(!relations.has(key))relations.set(key,{relation:key,declarations:[]});
 }
 const reviewGroups=Object.entries(policy.relationGroups);
 const rows=[...relations.values()].sort((a,b)=>a.relation.localeCompare(b.relation)).map(r=>{
  const groups=reviewGroups.filter(([,g])=>g.relations.includes(r.relation));
  if(groups.length!==1)throw Error('inventory_relation_review_missing_or_duplicated:'+r.relation);
  const [group]=groups[0];const category=r.relation==='public.profiles'?'profile':r.relation.replace(/^public\./,'');
  return {...r,group,exportedCategory:r.relation.startsWith('public.')&&Object.hasOwn(fields,category)?category:null,
   hostedInV2:catalog.tables.some(t=>t.schema+'.'+t.table===r.relation),
   directClientReferences:references.filter(x=>x.kind==='relation'&&x.name===r.relation.replace(/^public\./,''))};
 });
 for(const [,g] of reviewGroups)for(const relation of g.relations)if(!relations.has(relation))throw Error('inventory_stale_review_entry');
 for(const store of policy.nonRelationalStores)for(const path of store.sources){if(!sources.some(s=>s.path===path))sources.push({path,sha256:sha256(read(path)),kind:'device_or_operational_store'});}
 return {schemaVersion:1,purpose:'complete_review_ledger_of_scanned_sources_not_full_export_or_production_inventory',
  projectRef:STAGING_REF,catalogObservedAtUtc:catalog.observed_at_utc,
  reviewPolicy:{canonicalSha256:sha256(JSON.stringify(policy)),status:policy.status,
   groups:Object.fromEntries(reviewGroups.map(([name,g])=>[name,g.disposition])),dynamicReferenceReview:policy.dynamicReferenceReview},
  sources:sources.sort((a,b)=>a.path.localeCompare(b.path)),sourceScope:{sqlFiles:sqlFiles.length,codeFiles:codeFiles.length,
   limitations:['declarations_not_final_schema','dynamic_SQL_and_dynamic_client_names_require_separate_review','production_not_accessed','external_provider_retention_not_observed']},
  relations:rows,clientReferences:references,nonRelationalStores:policy.nonRelationalStores,coverage,
  counts:{relations:rows.length,hosted:catalog.tables.length,exportCategories:coverage.categories.length,missingExportTables:coverage.missingTables.length},
  overallQualification:'BLOCKED',releaseReady:false};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv.length!==5)throw Error('usage');
  const [catalog,policy]=process.argv.slice(2,4).map(p=>JSON.parse(readFileSync(p,'utf8')));
  const out=resolve(process.argv[4]);if(relative(ROOT,out).startsWith('..'))throw Error('output');
  const result=buildInventory(catalog,policy);writeFileSync(out,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify({status:'INVENTORY_PREPARED',...result.counts,qualification:'BLOCKED'}));
 }catch{console.error('privacy_inventory_invalid');process.exitCode=1;}
}
