// Generates a reviewed candidate. Never opens a network connection or applies SQL.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {buildBillingProjection,projections} from '../tests/subscriptions/staging-export/billing/projection.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const read=p=>readFileSync(root+'/'+p,'utf8');
const literal=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
export const project='axlfbhiedcrefyffmfvs',purpose='a17-billing-export-v1';
export function buildBillingExportSchema(){
 const catalogText=read('tests/subscriptions/evidence/A17-V4-COVERAGE-CATALOG-2026-12-12.json');
 const queryText=read('tests/subscriptions/staging-export/v4-catalog-query.sql');
 assert.equal(createHash('sha256').update(catalogText).digest('hex'),'9fee11a20af1eaad8195a50a4e54bebad7a670901d1e7aca98dbefae8a752c34','billing baseline drift');
 assert.equal(createHash('sha256').update(queryText).digest('hex'),'2a03c1a8181d6c2ba60e0371c98829e9c473c6227e82c052111f8d2dc331e4eb','billing catalog query drift');
 const baseline=JSON.parse(catalogText);
 const query=queryText.trim().replace(/;$/,'');
 const fixed=literal({tables:baseline.tables,functions:baseline.functions});
 const same=`IF (SELECT inventory-'observed_at_utc' FROM (${query}) c) IS DISTINCT FROM ${fixed}
 THEN RAISE EXCEPTION 'a17_billing_catalog_or_authority_drift'; END IF;`;
 const controls=`IF billing_candidate.release_enabled() IS DISTINCT FROM false
 OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled)<>1
 OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled)<>1
 OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled)<>1
 OR EXISTS(SELECT FROM private.app_admins) OR to_regclass('cron.job') IS NOT NULL
 THEN RAISE EXCEPTION 'a17_billing_controls_not_off'; END IF;`;
 const projection=buildBillingProjection();
 const hash=createHash('sha256').update(projection).digest('hex');
 const body=`SET LOCAL search_path=public,extensions,pg_temp;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='45s';
DO $target$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${project}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${purpose}'
 THEN RAISE EXCEPTION 'a17_billing_staging_required'; END IF;
END $target$;
LOCK TABLE auth.users,auth.sessions,${baseline.tables.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table).join(',')} IN SHARE MODE;
DO $pre$ BEGIN
 ${same} ${controls}
 IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM public.profiles)<>3
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid')
 OR role IS DISTINCT FROM 'authenticated' OR email_confirmed_at IS NULL OR is_anonymous IS DISTINCT FROM false)
 OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_billing_records_v1')
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,'public','CREATE'))
 THEN RAISE EXCEPTION 'a17_billing_fixture_or_schema_mismatch'; END IF;
END $pre$;
${projection}
DO $post$ BEGIN
 ${same} ${controls}
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.export_my_billing_records_v1()'::regprocedure
 AND prosecdef AND provolatile='s' AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""']
 AND pronargs=0 AND prorettype='jsonb'::regtype
 AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${createHash('sha256').update('\n'+projection.split(' AS $$\n')[1].split('\n$$;')[0]+'\n').digest('hex')}'
 AND NOT has_function_privilege('anon',oid,'EXECUTE') AND has_function_privilege('authenticated',oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',oid,'EXECUTE')) THEN RAISE EXCEPTION 'a17_billing_rpc_mismatch'; END IF;
END $post$;`;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n';
 return {body,sql,manifest:{schemaVersion:1,status:'OFFLINE_CANDIDATE_NOT_APPLIED',projectRef:project,purpose,
 sqlSha256:createHash('sha256').update(sql).digest('hex'),projectionSha256:hash,
 newTables:[],newFunctions:['public.export_my_billing_records_v1()'],
 candidateCategories:Object.keys(projections).length,candidateFields:Object.values(projections).reduce((n,p)=>n+Object.keys(p.fields).length,0),
 hostedApplied:false,collectorIntegrated:false,fullA17Pass:false,releaseReady:false}};
}
