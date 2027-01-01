// Pure guard for logical recovery only. The native rollback fingerprint remains
// byte-exact with raw ACLs. Only interpretation of a restored catalog differs.
import {checked,firstDifference,strictCompare} from './recovery-diagnostics.mjs';
import {compareNonAclWithConstraint} from './recovery-constraint-audit.mjs';
const key = id => JSON.stringify(id);
const sorted = ids => ids.map(key).sort();
const privileges={relation:['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'],column:['SELECT','INSERT','UPDATE','REFERENCES'],routine:['EXECUTE'],schema:['USAGE','CREATE']};
const expectedRights=Object.fromEntries(Object.entries(privileges).map(([k,v])=>[k,v.length]));
const safeName = x => typeof x==='string' && /^[a-zA-Z0-9_.-]+$/.test(x);
export function aclQuery(template,scope){
  const list = values => {
    if (!Array.isArray(values)||!values.length||new Set(values).size!==values.length||values.some(n=>typeof n!=='string'||!/^(auth|private|public)\.[a-z_][a-z0-9_]*$/.test(n))) throw Error('invalid_frozen_scope');
    return 'ARRAY['+values.map(n=>"'"+n+"'").join(',')+']::text[]';
  };
  if ((template.match(/__RELATIONS__/g)||[]).length!==1||(template.match(/__ROUTINES__/g)||[]).length!==1) throw Error('invalid_audit_template');
  return template.replace('__RELATIONS__',list(scope.relation_refs)).replace('__ROUTINES__',list(scope.function_names));
}
function expectedObjects(catalog){
  const ids=[];
  for(const r of catalog.relations) {
    if (!['r','p','v','m','f','S'].includes(r.kind)) throw Error('unsupported_relkind');
    // The frozen tracked scope is table-like. Reject sequence here, rather than
    // treating its distinct effective-rights matrix as if it were a table.
    if(r.kind==='S')throw Error('sequence_scope_not_qualified');
    ids.push(['relation',r.schema,r.name,'']);
    for(const c of r.columns) ids.push(['column',r.schema,r.name,c.name]);
  }
  for(const f of catalog.functions)ids.push(['routine',f.schema,f.name,f.args]);
  for(const s of ['auth','private','public'])ids.push(['schema',s,s,'']);
  if(new Set(sorted(ids)).size!==ids.length)throw Error('duplicate_catalog_identity');
  return ids;
}
function grantTuple(g) {
  return Array.isArray(g)&&g.length===4&&typeof g[0]==='string'&&g[0].length>0&&(g[1]===null||(typeof g[1]==='string'&&g[1].length>0))&&/^[A-Z]+$/.test(g[2])&&typeof g[3]==='boolean';
}
function validateProof(catalog,proof,label,report){
  const expect=sorted(expectedObjects(catalog)), objects=proof?.objects, effective=proof?.effective, roles=proof?.roles;
  checked(Array.isArray(objects)&&Array.isArray(effective)&&Array.isArray(roles)&&Array.isArray(proof?.defaults)&&Array.isArray(proof?.memberships),label+'_SHAPE',report);
  const names=roles.map(r=>r.role_name);
  checked(names.length>0&&names.every(safeName)&&new Set(names).size===names.length&&['anon','authenticated','service_role','postgres','supabase_auth_admin','authenticator'].every(n=>names.includes(n))&&roles.every(r=>['rolsuper','rolinherit','rolcreaterole','rolcreatedb','rolcanlogin','rolbypassrls'].every(k=>typeof r[k]==='boolean')),label+'_ROLES',report);
  const grantBound=g=>grantTuple(g)&&names.includes(g[0])&&(g[1]===null||names.includes(g[1]));
  const uniqueGrants=grants=>new Set(grants.map(key)).size===grants.length;
  checked(proof.memberships.every(m=>Array.isArray(m)&&m.length===6&&m.slice(0,3).every(n=>names.includes(n))&&m.slice(3).every(b=>typeof b==='boolean')),label+'_MEMBERSHIPS_SHAPE',report);
  checked(objects.every(o=>Array.isArray(o.id)&&o.id.length===4&&Object.hasOwn(privileges,o.id[0])&&names.includes(o.owner)&&typeof o.implicit==='boolean'&&Array.isArray(o.grants)&&uniqueGrants(o.grants)&&o.grants.every(g=>grantBound(g)&&privileges[o.id[0]].includes(g[2]))),label+'_DIRECT_SHAPE',report);
  strictCompare(expect,sorted(objects.map(o=>o.id)),label+'_DIRECT_SCOPE',report);
  strictCompare(expect,sorted(effective.map(o=>o.id)),label+'_EFFECTIVE_SCOPE',report);
  checked(effective.every(o=>o.null_checks===0&&o.checks===names.length*expectedRights[o.id[0]]&&/^[0-9a-f]{64}$/.test(o.digest)),label+'_EFFECTIVE_COMPLETE',report);
  checked(proof.defaults.every(d=>names.includes(d.owner)&&(d.schema_name===null||typeof d.schema_name==='string')&&typeof d.object_type==='string'&&Array.isArray(d.grants)&&uniqueGrants(d.grants)&&d.grants.every(grantBound)),label+'_DEFAULTS_SHAPE',report);
  // Tie original ACL fields to native proof of implicit vs explicit state.
  const byId=new Map(objects.map(o=>[key(o.id),o]));
  const expectImplicit=(id,raw)=>{
    if(typeof raw!=='string')throw Error('missing_raw_acl');
    return byId.get(key(id))?.implicit===(raw==='');
  };
  const consistency=catalog.relations.every(r=>expectImplicit(['relation',r.schema,r.name,''],r.acl)&&r.columns.every(c=>expectImplicit(['column',r.schema,r.name,c.name],c.acl)))&&catalog.functions.every(f=>expectImplicit(['routine',f.schema,f.name,f.args],f.acl));
  checked(consistency,label+'_RAW_REPRESENTATION_BOUND',report);
}
function withoutAcl(catalog){
  // Exactly the known raw ACL fields only. Never remove an owner, RLS, trigger,
  // constraint, index, column definition, routine or effective access field.
  const omit=o=>{if(!Object.hasOwn(o,'acl'))throw Error('missing_raw_acl');const {acl,...rest}=o;return rest;};
  return {...catalog,relations:catalog.relations.map(r=>({...omit(r),columns:r.columns.map(omit)})),functions:catalog.functions.map(omit)};
}
function directCanonical(objects){
  return objects.map(({implicit,...o})=>o);
}
function rawAclOnly(catalog){
  return {relations:catalog.relations.map(r=>({schema:r.schema,name:r.name,acl:r.acl,columns:r.columns.map(c=>({name:c.name,acl:c.acl}))})),functions:catalog.functions.map(f=>({schema:f.schema,name:f.name,args:f.args,acl:f.acl}))};
}
export function compareRecoveredLogical(expected,actual,report=console.log){
  // All independent dimensions run and report before one final fail-closed
  // decision. This collects evidence without allowing partial proof to commit.
  validateProof(expected.catalog,expected.aclProof,'SOURCE_ACL',report);
  validateProof(actual.catalog,actual.aclProof,'DESTINATION_ACL',report);
  const failures=[];
  const isolated=(name,fn)=>{try{fn();}catch{failures.push(name);report('FAIL_RECOVERY_DIMENSION '+name);}};
  const before=failures.length;
  isolated('DIRECT_ACL',()=>strictCompare(directCanonical(expected.aclProof.objects),directCanonical(actual.aclProof.objects),'LOGICAL_DIRECT_GRANTOR_GRANTEE_PRIVILEGE_GRANT_OPTION_EXACT',report));
  isolated('EFFECTIVE_ACL',()=>strictCompare(expected.aclProof.effective,actual.aclProof.effective,'LOGICAL_ALL_ROLE_EFFECTIVE_RIGHTS_EXACT',report));
  isolated('DEFAULT_ACL',()=>strictCompare(expected.aclProof.defaults,actual.aclProof.defaults,'LOGICAL_DEFAULT_PRIVILEGES_EXACT',report));
  isolated('ROLE_ATTRIBUTES',()=>strictCompare(expected.aclProof.roles,actual.aclProof.roles,'LOGICAL_ROLE_ATTRIBUTES_EXACT',report));
  isolated('ROLE_MEMBERSHIPS',()=>strictCompare(expected.aclProof.memberships,actual.aclProof.memberships,'LOGICAL_ROLE_MEMBERSHIPS_EXACT',report));
  if(failures.length===before){
    const raw=firstDifference(rawAclOnly(expected.catalog),rawAclOnly(actual.catalog));
    if(raw)report('ACL_REPRESENTATION_DIFFERENCE_ONLY '+raw);
    report('PASS_CHECK LOGICAL_ACL_PROOF_COMPLETE');
  }
  isolated('SCOPED_DATA',()=>strictCompare(expected.data,actual.data,'LOGICAL_SCOPED_DATA_EXACT',report));
  isolated('NON_ACL_CATALOG',()=>compareNonAclWithConstraint(withoutAcl(expected.catalog),withoutAcl(actual.catalog),expected.constraintProof,actual.constraintProof,report));
  if(failures.length){report('FAIL_RECOVERY_DIMENSIONS_COUNT '+failures.length);throw Error('logical_recovery_integrity_failed');}
  report('PASS_CHECK LOGICAL_RECOVERY_ALL_DIMENSIONS_EXACT_OR_NARROWLY_PROVEN');
}
