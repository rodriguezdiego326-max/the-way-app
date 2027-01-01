// Logical restore ONLY, never same-database rollback/admission. Accept exactly
// the three immutable predicates in the published push-token CHECK, even if
// native pg_dump/pg_restore changes conjunction grouping. No generic SQL
// normalization, arithmetic rewriting, coercion, or relaxed predicates.
import {checked,strictCompare} from './recovery-diagnostics.mjs';
const target={schema:'public',table:'push_devices',name:'push_devices_token_check'};
const wanted=['char_length>=32','char_length<=255','token_exact_hex_regex'].sort();
const exactMetadata={type:'c',deferrable:false,deferred:false,validated:true,local:true,inherit_count:0,no_inherit:false,no_parent:true,no_index:true,no_referenced_relation:true,no_referenced_columns:true,no_fk_ops:true,no_exclusion_ops:true,columns:[['token','text',true]]};
export function tokenCheckPredicates(expr){
  if(typeof expr!=='string'||expr.length>2048)throw Error('invalid_check_expression');
  // Whitespace is immaterial outside the one exact regex literal. Every other
  // character must match this grammar. No comments, quoted identifiers, OR,
  // NOT, extra casts, functions/operators, or alternate textual patterns.
  const tokens=[];
  const lexer=/\s+|::|>=|<=|\(|\)|~|'\^\[0-9a-fA-F\]\+\$'|[A-Za-z_][A-Za-z_0-9]*|[0-9]+|\./gy;
  let pos=0;
  while(pos<expr.length){
    lexer.lastIndex=pos;const m=lexer.exec(expr);
    if(!m)throw Error('unrecognized_check_token');
    pos=lexer.lastIndex;if(!/^\s+$/.test(m[0]))tokens.push(m[0]);
  }
  let i=0;
  const take=s=>{if(tokens[i]!==s)throw Error('unexpected_check_token');i++;};
  function name(s){
    if(tokens[i]==='pg_catalog'){take('pg_catalog');take('.');}
    take(s);
  }
  function predicate(){
    if(tokens[i]==='token'){
      take('token');take('~');take("'^[0-9a-fA-F]+$'");
      // The native deparser emits a text cast; the untyped literal has exactly
      // the same type for the exact TEXT lhs/operator in the pinned search path.
      if(tokens[i]==='::'){take('::');name('text');}
      return ['token_exact_hex_regex'];
    }
    name('char_length');take('(');take('token');take(')');
    if(tokens[i]==='>='){take('>=');take('32');return ['char_length>=32'];}
    if(tokens[i]==='<='){take('<=');take('255');return ['char_length<=255'];}
    throw Error('unexpected_length_comparison');
  }
  function term(){
    if(tokens[i]==='('){take('(');const v=conjunction();take(')');return v;}
    return predicate();
  }
  function conjunction(){
    const values=term();while(tokens[i]==='AND'||tokens[i]==='and'){i++;values.push(...term());}
    return values;
  }
  const result=conjunction().sort();
  if(i!==tokens.length||JSON.stringify(result)!==JSON.stringify(wanted))throw Error('immutable_predicates_not_exact');
  return result;
}
function constraintEntry(catalog){
  const rels=catalog.relations.filter(r=>r.schema===target.schema&&r.name===target.table);
  if(rels.length!==1)throw Error('push_devices_identity_not_exact');
  const matches=rels[0].constraints.filter(c=>c.name===target.name);
  if(matches.length!==1)throw Error('push_device_constraint_identity_not_exact');
  return matches[0];
}
function proveOne(catalog,proof,label,report){
  checked(Array.isArray(proof)&&proof.length===1,label+'_CONSTRAINT_PROOF_SHAPE',report);
  const p=proof[0], entry=constraintEntry(catalog);
  checked(p.schema===target.schema&&p.table===target.table&&p.name===target.name&&/^[0-9a-f]{32}$/.test(p.definition_digest)&&p.definition_digest===entry.digest,label+'_CONSTRAINT_DIGEST_BOUND',report);
  strictCompare(exactMetadata,p.metadata,label+'_CONSTRAINT_METADATA_EXACT',report);
  const ctx=p.context;
  checked(ctx?.server_version==='170012'&&/^pg_catalog,\s*public$/.test(ctx?.search_path??'')&&ctx?.builtin_text===true&&ctx?.column_collation?.deterministic===true&&typeof ctx?.database?.encoding==='number'&&typeof ctx?.database?.provider==='string'&&typeof ctx?.column_collation?.schema==='string'&&typeof ctx?.column_collation?.name==='string',label+'_CONSTRAINT_CONTEXT_SHAPE',report);
  try{tokenCheckPredicates(p.expression);}catch{report('FAIL_CHECK '+label+'_CONSTRAINT_IMMUTABLE_PREDICATES');throw Error('immutable_push_token_predicates_unverified');}
  report('PASS_CHECK '+label+'_CONSTRAINT_IMMUTABLE_PREDICATES');
}
function replaceSingleDigest(catalog){
  const copy=structuredClone(catalog);
  constraintEntry(copy).digest='EXACT_FROZEN_PUSH_TOKEN_PREDICATES_AND_METADATA';
  return copy;
}
function reportConstraintDifferences(expected,actual,report){
  const safe=s=>typeof s==='string'&&/^[a-zA-Z0-9_.-]{1,120}$/.test(s)?s:'redacted';
  const entries=cat=>new Map(cat.relations.flatMap(r=>r.constraints.map(c=>[JSON.stringify([r.schema,r.name,c.name]),c.digest])));
  const lhs=entries(expected),rhs=entries(actual);
  const changed=[...new Set([...lhs.keys(),...rhs.keys()])].filter(k=>lhs.get(k)!==rhs.get(k)).sort();
  if(changed.length)report('CONSTRAINT_DIGEST_DIFFERENCES_COUNT '+changed.length);
  for(const k of changed.slice(0,30))report('CONSTRAINT_DIGEST_DIFFERENCE '+JSON.parse(k).map(safe).join('.')+' '+(!lhs.has(k)?'DESTINATION_ONLY':!rhs.has(k)?'SOURCE_ONLY':'DIGEST_CHANGED'));
}
export function compareNonAclWithConstraint(expected,actual,sourceProof,destinationProof,report=console.log){
  // Every non-ACL field is compared strictly. Only the exact known CHECK can
  // take the exceptional native proof path; independent proof remains binding.
  reportConstraintDifferences(expected,actual,report);
  const e=constraintEntry(expected),a=constraintEntry(actual);
  proveOne(expected,sourceProof,'SOURCE',report);
  proveOne(actual,destinationProof,'DESTINATION',report);
  strictCompare(sourceProof[0].context,destinationProof[0].context,'LOGICAL_TOKEN_CHECK_COLLATION_TYPE_AND_SEARCH_PATH_EXACT',report);
  if(e.digest===a.digest){
    strictCompare(expected,actual,'LOGICAL_NON_ACL_CATALOG_EXACT',report);
    return;
  }
  strictCompare(replaceSingleDigest(expected),replaceSingleDigest(actual),'LOGICAL_NON_ACL_CATALOG_EXACT_EXCEPT_PROVEN_TOKEN_CHECK_ENCODING',report);
  report('PASS_CHECK LOGICAL_TOKEN_CHECK_PREDICATES_AND_METADATA_EQUAL');
}
