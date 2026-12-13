// Generates a reviewed candidate. Never opens a network connection or applies SQL.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {buildCommunityProjection,projections} from '../tests/subscriptions/staging-export/community/projection.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const read=p=>readFileSync(root+'/'+p,'utf8');
const literal=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
export const project='axlfbhiedcrefyffmfvs',purpose='a17-community-export-v1';
export function buildCommunityExportSchema(){
 const catalogText=read('tests/subscriptions/evidence/A17-V5-COVERAGE-CATALOG-2026-12-12.json');
 const queryText=read('tests/subscriptions/staging-export/v5-catalog-query.sql');
 assert.equal(createHash('sha256').update(catalogText).digest('hex'),'bc5de9877e47042cf9e5a531ab38214de6f67142364cd94c87328aef3060cd60','community baseline drift');
 assert.equal(createHash('sha256').update(queryText).digest('hex'),'a290e2e3ddf13a9ee824e23171898ee4d8adc8c7e2fe4b777fbd7ec3ddcf9d7d','community catalog query drift');
 const baseline=JSON.parse(catalogText);
 const query=queryText.trim().replace(/;$/,'');
 const fixed=literal({tables:baseline.tables,functions:baseline.functions});
 const same=`IF (SELECT inventory-'observed_at_utc' FROM (${query}) c) IS DISTINCT FROM ${fixed}
 THEN RAISE EXCEPTION 'a17_community_catalog_or_authority_drift'; END IF;`;
 const controls=`IF billing_candidate.release_enabled() IS DISTINCT FROM false
 OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled)<>1
 OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled)<>1
 OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled)<>1
 OR EXISTS(SELECT FROM private.app_admins) OR to_regclass('cron.job') IS NOT NULL
 THEN RAISE EXCEPTION 'a17_community_controls_not_off'; END IF;`;
 const projection=buildCommunityProjection();
 const hash=createHash('sha256').update(projection).digest('hex');
 const body=`SET LOCAL search_path=public,extensions,pg_temp;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='45s';
DO $target$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${project}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${purpose}'
 THEN RAISE EXCEPTION 'a17_community_staging_required'; END IF;
END $target$;
LOCK TABLE auth.users,auth.sessions,${baseline.tables.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table).join(',')} IN SHARE MODE;
DO $pre$ BEGIN
 ${same} ${controls}
 IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM public.profiles)<>3
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid')
 OR role IS DISTINCT FROM 'authenticated' OR email_confirmed_at IS NULL OR is_anonymous IS DISTINCT FROM false)
 OR EXISTS(SELECT FROM pg_proc WHERE (pronamespace='public'::regnamespace AND proname='export_my_community_records_v1') OR (pronamespace='private'::regnamespace AND proname='community_export_records_v1'))
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,'public','CREATE'))
 THEN RAISE EXCEPTION 'a17_community_fixture_or_schema_mismatch'; END IF;
END $pre$;
${projection}
DO $post$ BEGIN
 ${same} ${controls}
 ${[['private.community_export_records_v1',true,'plpgsql'],['public.export_my_community_records_v1',false,'sql']].map(([name,definer,language],i)=>`IF NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid='${name}()'::regprocedure
 AND p.prosecdef=${definer} AND p.provolatile='s' AND p.proowner='postgres'::regrole AND p.proconfig=ARRAY['search_path=""']
 AND p.pronargs=0 AND p.prorettype='jsonb'::regtype AND NOT p.proretset AND l.lanname='${language}'
 AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='${createHash('sha256').update(projection.split(' AS $$')[i+1].split('$$;')[0]).digest('hex')}'
 AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
 AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 THEN RAISE EXCEPTION 'a17_community_rpc_mismatch'; END IF;`).join('\n')}
END $post$;`;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n';
 return {body,sql,manifest:{schemaVersion:1,status:'OFFLINE_CANDIDATE_NOT_APPLIED',projectRef:project,purpose,
 sqlSha256:createHash('sha256').update(sql).digest('hex'),projectionSha256:hash,
 newTables:[],newFunctions:['private.community_export_records_v1()','public.export_my_community_records_v1()'],
 candidateCategories:Object.keys(projections).length,candidateFields:Object.values(projections).reduce((n,p)=>n+Object.keys(p.fields).length,0),
 hostedApplied:false,collectorImplemented:true,installedUiIntegrated:false,candidateExportCategories:68,candidateExportFields:517,fullA17Pass:false,releaseReady:false}};
}
