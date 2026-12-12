// Offline assembly only. No database connection, Auth calls, seed or workflow.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {buildDeletionExtension} from './assemble-deletion-extension.mjs';
import {sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';
import {authorityQuery} from './assemble-staging-export-schema.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
const quote=x=>"'"+x.replaceAll("'","''")+"'";
const arr=xs=>'ARRAY['+xs.map(quote).join(',')+']::text[]';
const literal=x=>quote(JSON.stringify(x))+'::jsonb';
export const project='axlfbhiedcrefyffmfvs';
export const purpose='a17-personal-export-v3';
export function buildPersonalExportSchema({read=p=>readFileSync(root+'/'+p,'utf8')}={}){
 const lockText=read('tests/subscriptions/staging-export/personal/source-lock.json');
 const lock=JSON.parse(lockText);
 assert.equal(sha(lockText),SOURCE_LOCK_SHA256,'personal source lock drift');
 for(const file of lock.inputs)assert.equal(sha(read(file.path)),file.sha256,'personal source drift');
 const specs=JSON.parse(read('tests/subscriptions/staging-export/personal/projection-contract.json')).categories;
 const names=Object.keys(specs);assert.equal(names.length,28);
 const tables=[...names.filter(n=>n!=='walks'),'circles'];
 const chosen=sqlStatements(buildDeletionExtension({withTranslation:true,read}).sql).flatMap(({text})=>{
  const found=/^(?:CREATE TABLE (?:IF NOT EXISTS )?|ALTER TABLE )(?:public\.)?(\w+)/i.exec(text);
  return found&&tables.includes(found[1])&&!/ENABLE ROW LEVEL SECURITY/i.test(text)?[{table:found[1],text}]:[];
 });
 for(const path of lock.extraDdlSources){
  for(const {text} of sqlStatements(read(path))){
   const found=/^CREATE TABLE (?:IF NOT EXISTS )?(?:public\.)?(\w+)/i.exec(text);
   if(found&&tables.includes(found[1]))chosen.push({table:found[1],text});
  }
 }
 // Preserve Build 148's shared catechism ownership semantics without replaying its writes/RPCs.
 const family=sqlStatements(read(lock.familySource)).filter(({text})=>/^ALTER TABLE public\.catechism_progress\b/i.test(text));
 assert.equal(family.length,3);chosen.push(...family.map(({text})=>({table:'catechism_progress',text})));
 assert.deepEqual(chosen.map(x=>({table:x.table,sha256:sha(x.text)})),lock.selectedDdl);
 assert.deepEqual(chosen.filter(x=>/^CREATE TABLE/i.test(x.text)).map(x=>x.table).sort(),[...tables].sort());
 const ddl=chosen.map(x=>x.text.replace(/^CREATE TABLE IF NOT EXISTS /i,'CREATE TABLE '));
 const baseline=JSON.parse(read('tests/subscriptions/evidence/A17-INSTALLED-CATALOG-2026-12-11.json')).catalog.tables;
 // The original catalog ordered foreign keys only by local column. Multiple
 // constraints on that column have no deterministic tie order across engines.
 // Canonicalize the complete tuple; preserve duplicate constraints and values.
 for(const table of baseline)table.foreign_keys.sort((a,b)=>{
  for(const k of ['column','target_schema','target_table','target_column']){
   if(a[k]!==b[k])return a[k]<b[k]?-1:1;
  }return 0;
 });
 assert.equal(baseline.length,43);
 const catalog=read('tests/subscriptions/staging-export/catalog-query.sql').trim().replace(/;$/,'')
  .replace('order by a.attname) from pg_constraint f','order by a.attname,rn.nspname,rc.relname,ra.attname) from pg_constraint f');
 const authority=JSON.parse(read('tests/subscriptions/staging-export/schema-source-lock.json')).authorityFunctions;
 const functionQuery=authorityQuery(authority.map(x=>x.signature));
 const sorted=[...authority].sort((a,b)=>a.signature.localeCompare(b.signature));
 const sameAuthority=`IF (${functionQuery}) IS DISTINCT FROM ${literal(sorted)} THEN RAISE EXCEPTION 'a17_personal_authority_drift'; END IF;`;
 const controls=`IF billing_candidate.release_enabled() IS DISTINCT FROM false
  OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled)<>1
  OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled)<>1
  OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled)<>1
  OR EXISTS(SELECT FROM private.app_admins) OR to_regclass('cron.job') IS NOT NULL
  THEN RAISE EXCEPTION 'a17_personal_controls_not_off'; END IF;`;
 const existing=baseline.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table);
 const access=names.map(table=>{
  const spec=specs[table],columns=[...new Set([spec.key,spec.owner,...Object.keys(spec.fields)])];
  let using=spec.owner==='family_profile_id'?'(SELECT private.staging_export_actor()) IS NOT NULL AND private.is_family_account_member(family_profile_id)':spec.owner+'=(SELECT private.staging_export_actor())';
  if(spec.parent){const [fk,parent,pk]=spec.parent;using+=` AND EXISTS(SELECT FROM public.${parent} p WHERE p.${pk}=${table}.${fk} AND p.user_id=(SELECT private.staging_export_actor()))`;}
  return `CREATE POLICY a17_personal_read_${table} ON public.${table} FOR SELECT TO authenticated USING (${using});
GRANT SELECT (${columns.join(',')}) ON public.${table} TO authenticated;
CREATE INDEX a17_personal_owner_${table} ON public.${table} (${[...new Set([spec.owner,spec.key])].join(',')});`;
 }).join('\n');
 const body=`SET LOCAL search_path=public,extensions,pg_temp;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='45s';
DO $target$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${project}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${purpose}'
 THEN RAISE EXCEPTION 'a17_personal_staging_required'; END IF;
END $target$;
LOCK TABLE auth.users,auth.sessions,${existing.join(',')} IN SHARE MODE;
DO $pre$ BEGIN
 IF (SELECT inventory->'tables' FROM (${catalog}) c) IS DISTINCT FROM ${literal(baseline)}
 THEN RAISE EXCEPTION 'a17_personal_catalog_drift'; END IF;
 ${sameAuthority} ${controls}
 IF (SELECT count(*) FROM auth.users)<>3 OR EXISTS(SELECT FROM auth.sessions)
 OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid')
 OR role IS DISTINCT FROM 'authenticated' OR email_confirmed_at IS NULL OR is_anonymous IS DISTINCT FROM false)
 OR (SELECT count(*) FROM public.profiles)<>3
 OR EXISTS(SELECT FROM unnest(${arr(tables)}) n WHERE to_regclass('public.'||n) IS NOT NULL)
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,'public','CREATE'))
 THEN RAISE EXCEPTION 'a17_personal_fixture_or_schema_mismatch'; END IF;
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='private.staging_export_actor()'::regprocedure
 AND prosecdef AND provolatile='s' AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""']
 AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=${quote(lock.helperBodySha256)}
 AND NOT has_function_privilege('anon',oid,'EXECUTE') AND has_function_privilege('authenticated',oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',oid,'EXECUTE')) THEN RAISE EXCEPTION 'a17_personal_helper_drift'; END IF;
END $pre$;
${ddl.join('\n')}
${tables.map(t=>'ALTER TABLE public.'+t+' ENABLE ROW LEVEL SECURITY;').join('\n')}
REVOKE ALL ON TABLE ${tables.map(t=>'public.'+t).join(',')} FROM PUBLIC,anon,authenticated,service_role;
${access}
DO $post$ DECLARE t text; r text; BEGIN
 ${sameAuthority} ${controls}
 IF (SELECT jsonb_agg(v ORDER BY v->>'schema',v->>'table') FROM (${catalog}) c,LATERAL jsonb_array_elements(c.inventory->'tables') v
 WHERE NOT(v->>'schema'='public' AND v->>'table'=ANY(${arr([...tables,'walks'])}))) IS DISTINCT FROM
 ${literal(baseline.filter(t=>!(t.schema==='public'&&t.table==='walks')))} THEN RAISE EXCEPTION 'a17_personal_unrelated_catalog_changed'; END IF;
 FOREACH t IN ARRAY ${arr([...tables,'walks'])} LOOP
  IF NOT EXISTS(SELECT FROM pg_class WHERE oid=to_regclass('public.'||t) AND relkind='r' AND relrowsecurity AND relowner='postgres'::regrole)
  THEN RAISE EXCEPTION 'a17_personal_rls_missing'; END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_table_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege(r,'public.'||t,'INSERT,UPDATE,REFERENCES')
   OR has_any_column_privilege(r,'public.'||t,'SELECT') IS DISTINCT FROM (r='authenticated' AND t<>'circles')
   THEN RAISE EXCEPTION 'a17_personal_grant_mismatch'; END IF;
  END LOOP;
 END LOOP;
END $post$;`;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n';
 return {sql,body,tables,categories:names,manifest:{schemaVersion:1,status:'OFFLINE_CANDIDATE_NOT_APPLIED',projectRef:project,purpose,sqlSha256:sha(sql),sourceLockSha256:SOURCE_LOCK_SHA256,newTables:tables.length,existingReadGrantOnly:['walks'],categories:names.length,hostedApplied:false,liveQualification:'NOT_RUN',fullA17Pass:false}};
}
// Updated only with a reviewed source lock; runtime drift fails before SQL creation.
export const SOURCE_LOCK_SHA256='7f3661a8adb698483d7c3f013a0cf4be9446fa3200894d0a01f23b985362cb29';
