// Deterministic synthetic fixture extension. Never creates Auth/session rows.
import {isDeepStrictEqual} from 'node:util';
import {LABELS,EMAILS,read,hash,exact,requireThat,buildFixture} from '../hosted/model.mjs';
import {installedRecord} from '../hosted/execution-context.mjs';
import {personalRows,specs} from './synthetic-fixture.mjs';
export const FIXTURE_V3='a17-personal-existing-users-v3';
export const ORIGINAL_TABLES=Object.keys(JSON.parse(read('tests/subscriptions/staging-export/hosted/row-specs.json'))).concat('family_account_memberships');
export const NEW_TABLES=Object.keys(specs).filter(t=>t!=='walks');
const hex=/^[a-f0-9]{64}$/;
export const quote=x=>"'"+x.replaceAll("'","''")+"'";
export const literal=x=>quote(JSON.stringify(x))+'::jsonb';
export function fingerprintExpression(table){requireThat(ORIGINAL_TABLES.includes(table));return `(SELECT encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' ORDER BY id),''),'UTF8')),'hex') FROM public.${table} t)`;}
export function fingerprintQuery(){return ORIGINAL_TABLES.map(t=>`SELECT '${t}'::text AS table_name,count(*)::int AS rows,${fingerprintExpression(t)} AS sha256 FROM public.${t}`).join('\nUNION ALL\n');}
export function buildPersonalFixture(input,baseline,{record=installedRecord()}={}){
 requireThat(exact(baseline,['capturedAtUtc','fingerprints','walks'])&&typeof baseline.capturedAtUtc==='string'&&Number.isFinite(Date.parse(baseline.capturedAtUtc)));
 const old=buildFixture(input);requireThat(input.nonce===record.fixtureNonce,'source_changed');
 requireThat(isDeepStrictEqual(baseline.fingerprints.map(x=>x.table_name).sort(),[...ORIGINAL_TABLES].sort()));
 for(const row of baseline.fingerprints)requireThat(exact(row,['table_name','rows','sha256'])&&row.rows===old.raw[row.table_name].length&&hex.test(row.sha256));
 requireThat(exact(baseline.walks,LABELS));
 const raw=Object.fromEntries(NEW_TABLES.map(t=>[t,[]])),expected=structuredClone(old.expected),perActor={};
 for(const [index,a]of LABELS.entries()){
  const own=old.perActor[a],family=old.recordId('family_profiles',a==='C'?'A':a),parents=Object.fromEntries(Object.entries(own).map(([t,rows])=>[t,rows[0]?.id]));
  const generated=personalRows(input.actorIds[a],family,index,parents);perActor[a]={};
  for(const table of NEW_TABLES){if(table==='catechism_progress'&&a==='C')continue;
   const row={...generated[table][0]};delete row.internal_payload;delete row.access_token;delete row.refresh_token;
   raw[table].push(row);perActor[a][table]=[row];
  }
  const walks=baseline.walks[a];requireThat(exact(walks,Object.keys(specs.walks.fields).filter(k=>k!=='id'))&&walks.passage_reference==='Psalm 23'&&walks.status==='pending'&&walks.estimated_minutes===7&&
   typeof walks.created_at==='string'&&Number.isFinite(Date.parse(walks.created_at))&&
   Object.entries(walks).every(([k,v])=>['passage_reference','status','created_at','estimated_minutes'].includes(k)||v===null),'prerequisite_failed');
  perActor[a].walks=[{...walks,id:old.recordId('walks',a),user_id:input.actorIds[a]}];
 }
 // Shared fixture C reads A's household; C's personal categories remain independent.
 perActor.C.catechism_progress=perActor.A.catechism_progress;
 for(const table of ['family_profiles','family_members','family_walks','family_prayers'])expected.C[table]=structuredClone(expected.A[table]);
 const coaching=['what_you_addressed_well','what_you_may_have_missed','listening','gospel_connection','scripture_to_study','apologetics_resources'];
 for(const a of LABELS)for(const [table,spec]of Object.entries(specs))expected[a][table]=perActor[a][table].map(row=>Object.fromEntries(Object.entries(spec.fields).map(([k,type])=>{
  requireThat(Object.hasOwn(row,k));return [k,type==='coaching'&&row[k]!==null?Object.fromEntries(coaching.filter(f=>Object.hasOwn(row[k],f)).map(f=>[f,row[k][f]])):row[k]];
 })));
 requireThat(isDeepStrictEqual(LABELS.map(a=>Object.values(expected[a]).reduce((n,r)=>n+r.length,0)),[1052,48,48]));
 return {old,raw,expected,perActor,baseline};
}
export function actorGuard(input){
 const actors=LABELS.map(a=>({id:input.actorIds[a],email:EMAILS[a]}));
 return `IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM auth.users u JOIN jsonb_to_recordset(${literal(actors)}) x(id uuid,email text) ON u.id=x.id AND u.email=x.email
 WHERE u.role='authenticated' AND u.email_confirmed_at IS NOT NULL AND u.last_sign_in_at IS NOT NULL AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) AND NOT u.is_anonymous)<>3
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 THEN RAISE EXCEPTION 'a17_v3_existing_provider_users_required'; END IF;`;
}
export function fingerprintGuard(baseline){return baseline.fingerprints.map(r=>`IF (SELECT count(*) FROM public.${r.table_name})<>${r.rows} OR ${fingerprintExpression(r.table_name)} IS DISTINCT FROM '${r.sha256}' THEN RAISE EXCEPTION 'a17_v3_original_fixture_changed'; END IF;`).join('\n');}
export function personalSourceIdentity(){return Object.fromEntries(['src/lib/dataExport.ts','src/lib/dataExportSanitizer.ts','src/lib/dataExportPersonal.ts','tests/subscriptions/staging-export/personal/hosted-model.mjs','tests/subscriptions/staging-export/personal/projection-contract.json','tests/subscriptions/staging-export/personal/synthetic-fixture.mjs','tests/subscriptions/staging-export/hosted/row-specs.json'].map(p=>[p,hash(read(p))]));}
