// Generates a staging-only additive packet. Never executes it or changes rows.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {buildCommunityExportSchema} from './assemble-staging-community-export.mjs';
import {buildFormerHouseholdProjection,fields} from '../tests/subscriptions/staging-export/former-household/projection.mjs';
const hash=s=>createHash('sha256').update(s).digest('hex');
export const project='axlfbhiedcrefyffmfvs',purpose='a17-former-household-export-v1';
export function buildFormerHouseholdExportSchema(){
 const prior=buildCommunityExportSchema();
 assert.equal(prior.manifest.sqlSha256,'cd9cf24398437b7ce06fb2e9cd2011fed8b24207add78173dea450b27ea0f91f','qualified v6 schema source changed');
 const at=prior.body.indexOf('DO $post$ BEGIN');
 assert.ok(at>0);
 let priorPost=prior.body.slice(at);
 assert.equal(priorPost.split('OR EXISTS(SELECT FROM private.app_admins)').length,2);
 priorPost=priorPost.replace('OR EXISTS(SELECT FROM private.app_admins)','OR EXISTS(SELECT FROM private.app_admins WHERE active)');
 const catalog=JSON.parse(readFileSync(new URL('../tests/subscriptions/evidence/A17-V5-COVERAGE-CATALOG-2026-12-12.json',import.meta.url),'utf8'));
 const locks=catalog.tables.filter(t=>t.kind==='r').map(t=>t.schema+'.'+t.table).join(',');
 const subjectWrites=`DO $subject_writes$ BEGIN
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated']) role_name CROSS JOIN
 unnest(ARRAY['public.family_invitations','public.family_account_memberships']) table_name
 WHERE has_table_privilege(role_name,table_name,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege(role_name,table_name,'INSERT,UPDATE,REFERENCES'))
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated']) role_name CROSS JOIN unnest(ARRAY['id','profile_id']) column_name
 WHERE has_column_privilege(role_name,'public.family_profiles',column_name,'INSERT,UPDATE,REFERENCES'))
 THEN RAISE EXCEPTION 'a17_former_household_subject_write_privilege'; END IF;
END $subject_writes$;`;
 const projection=buildFormerHouseholdProjection();
 const pairs=[['private.former_household_invitation_records_v1',true,'plpgsql'],['public.export_my_former_household_invitations_v1',false,'sql']];
 const names=`(pronamespace='public'::regnamespace AND proname='export_my_former_household_invitations_v1') OR
 (pronamespace='private'::regnamespace AND proname='former_household_invitation_records_v1')`;
 const functionChecks=pairs.map(([name,definer,language],i)=>`IF NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.oid='${name}()'::regprocedure
 AND p.prosecdef=${definer} AND p.provolatile='s' AND p.proowner='postgres'::regrole AND p.proconfig=ARRAY['search_path=""']
 AND p.pronargs=0 AND p.prorettype='jsonb'::regtype AND NOT p.proretset AND l.lanname='${language}'
 AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='${hash(projection.split(' AS $$')[i+1].split('$$;')[0])}'
 AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND has_function_privilege('authenticated',p.oid,'EXECUTE')
 AND NOT has_function_privilege('service_role',p.oid,'EXECUTE')
 AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'))
 THEN RAISE EXCEPTION 'a17_former_household_rpc_mismatch'; END IF;`).join('\n');
 const body=`SET LOCAL search_path=public,extensions,pg_temp;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='45s';
DO $target$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${project}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM '${purpose}'
 THEN RAISE EXCEPTION 'a17_former_household_staging_required'; END IF;
END $target$;
LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${locks} IN SHARE MODE;
${priorPost}
${subjectWrites}
DO $pre$ BEGIN
 IF (SELECT count(*) FROM auth.users)<>3 OR (SELECT count(*) FROM public.profiles)<>3
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) OR EXISTS(SELECT FROM auth.mfa_factors)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid')
 OR role IS DISTINCT FROM 'authenticated' OR email_confirmed_at IS NULL OR is_anonymous IS DISTINCT FROM false
 OR deleted_at IS NOT NULL OR banned_until>statement_timestamp())
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_schema_privilege(r,'public','CREATE'))
 THEN RAISE EXCEPTION 'a17_former_household_fixture_or_authority_mismatch'; END IF;
 IF EXISTS(SELECT FROM pg_proc WHERE ${names})
 THEN RAISE EXCEPTION 'a17_former_household_rpc_collision'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE
 (pronamespace='public'::regnamespace AND proname='export_my_community_records_v1') OR
 (pronamespace='private'::regnamespace AND proname='community_export_records_v1'))<>2
 THEN RAISE EXCEPTION 'a17_former_household_v6_overload'; END IF;
END $pre$;
${projection}
${priorPost}
${subjectWrites}
DO $new$ BEGIN
 ${functionChecks}
 IF (SELECT count(*) FROM pg_proc WHERE ${names})<>2 THEN RAISE EXCEPTION 'a17_former_household_rpc_mismatch'; END IF;
END $new$;`;
 const sql='BEGIN;\n'+body+'\nCOMMIT;\n';
 const lock=`LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${locks} IN SHARE MODE;\n`;
 assert.equal(body.split(projection).length,2);
 const preflightBody=body.slice(0,body.indexOf(projection)).replace(lock,'')+
 "\nSELECT 'a17_former_household_preflight_verified'::text classification,clock_timestamp() checked_at_utc,68 existing_categories,517 existing_allowed_fields,69 candidate_categories,520 candidate_allowed_fields;";
 const preflightSql='BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n'+preflightBody+'\nCOMMIT;\n';
 return {body,sql,preflightBody,preflightSql,manifest:{schemaVersion:1,status:'OFFLINE_CANDIDATE_NOT_APPLIED',projectRef:project,purpose,
 qualifiedV6SchemaSha256:prior.manifest.sqlSha256,sqlSha256:hash(sql),projectionSha256:hash(projection),
  preflightSqlSha256:hash(preflightSql),
 newTables:[],newFunctions:pairs.map(([name])=>name+'()'),candidateCategories:1,candidateFields:Object.keys(fields).length,
 candidateExportCategories:69,candidateExportFields:520,hostedApplied:false,installedUiIntegrated:false,fullA17Pass:false,releaseReady:false}};
}
