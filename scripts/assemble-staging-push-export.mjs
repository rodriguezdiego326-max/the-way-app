// Offline assembly only. This file cannot connect to a database or run Auth.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {sqlStatements} from './assemble-subscription-staging-bootstrap.mjs';
import {authorityQuery} from './assemble-staging-export-schema.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const sha=x=>createHash('sha256').update(x).digest('hex');
const quote=x=>"'"+x.replaceAll("'","''")+"'";
const literal=x=>quote(JSON.stringify(x))+'::jsonb';
export const project='axlfbhiedcrefyffmfvs';
export const purpose='a17-push-export-v4';
const names=['push_devices','push_deliveries'];

export function buildPushExportSchema({read=p=>readFileSync(root+'/'+p,'utf8')}={}){
 const lockText=read('tests/subscriptions/staging-export/push/source-lock.json'),lock=JSON.parse(lockText);
 assert.equal(sha(lockText),SOURCE_LOCK_SHA256,'push source lock drift');
 for(const file of lock.inputs)assert.equal(sha(read(file.path)),file.sha256,'push source drift: '+file.path);
 const source=sqlStatements(read(lock.foundation));
 const ddl=source.filter(s=>/^CREATE TABLE IF NOT EXISTS public\.push_(devices|deliveries)\b/.test(s.text)
  || /^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS push_(devices|deliveries)_/.test(s.text)).map(s=>s.text);
 // Replay the existing token-constraint correction, without its registration RPC.
 ddl.push(...sqlStatements(read(lock.tokenCorrection)).filter(s=>/^ALTER TABLE public\.push_devices\b/.test(s.text)).map(s=>s.text));
 assert.deepEqual(ddl.map(sha),lock.selectedDdlSha256,'push DDL drift');
 assert.equal(ddl.length,7);
 const baseline=JSON.parse(read(lock.catalog)).tables;
 assert.equal(baseline.length,71);
 for(const table of baseline)table.foreign_keys.sort((a,b)=>{
  for(const k of ['column','target_schema','target_table','target_column'])if(a[k]!==b[k])return a[k]<b[k]?-1:1;
  return 0;
 });
 const query=read('tests/subscriptions/staging-export/current-catalog-query.sql').trim().replace(/;$/,'')
  .replace('order by a.attname) from pg_constraint f','order by a.attname,rn.nspname,rc.relname,ra.attname) from pg_constraint f');
 const authority=JSON.parse(read('tests/subscriptions/staging-export/schema-source-lock.json')).authorityFunctions;
 const sameAuthority=`IF (${authorityQuery(authority.map(x=>x.signature))}) IS DISTINCT FROM ${literal([...authority].sort((a,b)=>a.signature.localeCompare(b.signature)))}
 THEN RAISE EXCEPTION 'a17_push_authority_drift'; END IF;
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='private.staging_export_actor()'::regprocedure
 AND prosecdef AND provolatile='s' AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""']
 AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=${quote(lock.helperBodySha256)}
 AND NOT has_function_privilege('anon',oid,'EXECUTE') AND has_function_privilege('authenticated',oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',oid,'EXECUTE')) THEN RAISE EXCEPTION 'a17_push_helper_drift'; END IF;`;
 const controls=`IF billing_candidate.release_enabled() IS DISTINCT FROM false
 OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled)<>1
 OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled)<>1
 OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled)<>1
 OR EXISTS(SELECT FROM private.app_admins) OR to_regclass('cron.job') IS NOT NULL
 THEN RAISE EXCEPTION 'a17_push_controls_not_off'; END IF;`;
 const projection=read('tests/subscriptions/staging-export/push/projection.sql');
 const functionBody=projection.split(' AS $$\n')[1]?.split('\n$$;')[0];
 assert.ok(functionBody);
 const body=`SET LOCAL search_path=public,extensions,pg_temp;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='45s';
DO $target$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${project}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${purpose}'
 THEN RAISE EXCEPTION 'a17_push_staging_required'; END IF;
END $target$;
LOCK TABLE auth.users,auth.sessions,${baseline.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table).join(',')} IN SHARE MODE;
DO $pre$ BEGIN
 IF (SELECT inventory->'tables' FROM (${query}) c) IS DISTINCT FROM ${literal(baseline)}
 THEN RAISE EXCEPTION 'a17_push_catalog_drift'; END IF;
 ${sameAuthority} ${controls}
 IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM public.profiles)<>3
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid')
 OR role IS DISTINCT FROM 'authenticated' OR email_confirmed_at IS NULL OR is_anonymous IS DISTINCT FROM false)
 OR to_regclass('public.push_devices') IS NOT NULL OR to_regclass('public.push_deliveries') IS NOT NULL
 OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_push_records_v1')
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,'public','CREATE'))
 THEN RAISE EXCEPTION 'a17_push_fixture_or_schema_mismatch'; END IF;
END $pre$;
${ddl.map(s=>s.replace('IF NOT EXISTS ','')).join('\n')}
ALTER TABLE public.push_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.push_devices,public.push_deliveries FROM PUBLIC,anon,authenticated,service_role;
${projection}
DO $post$ DECLARE t text; r text; BEGIN
 ${sameAuthority} ${controls}
 IF (SELECT jsonb_agg(v ORDER BY v->>'schema',v->>'table') FROM (${query}) c,LATERAL jsonb_array_elements(c.inventory->'tables') v
 WHERE NOT(v->>'schema'='public' AND v->>'table'=ANY(ARRAY['push_devices','push_deliveries']))) IS DISTINCT FROM ${literal(baseline)}
 THEN RAISE EXCEPTION 'a17_push_unrelated_catalog_changed'; END IF;
 FOREACH t IN ARRAY ARRAY['push_devices','push_deliveries'] LOOP
  IF NOT EXISTS(SELECT FROM pg_class WHERE oid=to_regclass('public.'||t) AND relkind='r' AND relrowsecurity AND relowner='postgres'::regrole)
  OR EXISTS(SELECT FROM pg_policy WHERE polrelid=to_regclass('public.'||t)) THEN RAISE EXCEPTION 'a17_push_rls_mismatch'; END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_table_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_any_column_privilege(r,'public.'||t,'SELECT,INSERT,UPDATE,REFERENCES')
   THEN RAISE EXCEPTION 'a17_push_direct_access_exposed'; END IF;
  END LOOP;
 END LOOP;
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.export_my_push_records_v1()'::regprocedure
 AND prosecdef AND provolatile='s' AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""']
 AND pronargs=0 AND prorettype='jsonb'::regtype
 AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')=${quote(sha('\n'+functionBody+'\n'))}
 AND NOT has_function_privilege('anon',oid,'EXECUTE') AND has_function_privilege('authenticated',oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',oid,'EXECUTE')) THEN RAISE EXCEPTION 'a17_push_rpc_mismatch'; END IF;
END $post$;`;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n';
 return {body,sql,tables:names,manifest:{schemaVersion:1,status:'OFFLINE_CANDIDATE_NOT_APPLIED',projectRef:project,purpose,
  sqlSha256:sha(sql),sourceLockSha256:SOURCE_LOCK_SHA256,newTables:names,newFunctions:['public.export_my_push_records_v1()'],
  exportVersion:4,addedCategories:2,addedFields:13,totalCategories:50,totalFields:442,
  hostedApplied:false,liveQualification:'NOT_RUN',physicalDeviceQualification:'NOT_RUN',fullA17Pass:false,releaseReady:false}};
}

export const SOURCE_LOCK_SHA256='a74f48f7240b1b6fd117b97f8d69d9447abfec793d6ab448d7c9b3aa5512580e';
