import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
export const PROJECT='axlfbhiedcrefyffmfvs';
export const BASELINE='d77fb655c7e4bec6b127a54453ddcd5ad3912bdc66ec42504b244311191cdaa7';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
export function additiveBody() {
 return `SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='45s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${PROJECT}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM 'a17-communication-preferences-v1'
 THEN RAISE EXCEPTION 'preference_staging_required'; END IF;
 IF to_regclass('private.communication_preferences') IS NOT NULL
 OR to_regnamespace('preference_export_candidate') IS NOT NULL
 OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_communication_preferences_v1')
 THEN RAISE EXCEPTION 'preference_install_collision'; END IF;
 IF (SELECT count(*) FROM auth.users)<>3 OR EXISTS(SELECT FROM auth.sessions)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid'))
 THEN RAISE EXCEPTION 'preference_fixture_changed'; END IF;
END $guard$;
${read('./adapter.sql')}
${read('./projection.sql')}
CREATE FUNCTION public.export_my_communication_preferences_v1() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT preference_export_candidate.export_preferences()$$;
REVOKE ALL ON FUNCTION public.export_my_communication_preferences_v1() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_communication_preferences_v1() TO authenticated;
INSERT INTO private.communication_preferences(profile_id,channel,opted_in,updated_at)
 SELECT u.id,v.channel,v.opted_in,'2026-12-01T12:00:00Z'::timestamptz FROM auth.users u
 JOIN (VALUES ('solapath-qualification-v2-a17-a@example.invalid','email',false),
 ('solapath-qualification-v2-a17-a@example.invalid','in_app',false),
 ('solapath-qualification-v2-a17-a@example.invalid','push',true),
 ('solapath-qualification-v2-a17-b@example.invalid','email',true)) v(email,channel,opted_in) ON v.email=u.email;
DO $post$ BEGIN
 IF (SELECT count(*) FROM private.communication_preferences)<>4
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_table_privilege(r,'private.communication_preferences','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 OR EXISTS(SELECT FROM pg_trigger WHERE tgrelid='private.communication_preferences'::regclass AND NOT tgisinternal)
 OR EXISTS(SELECT FROM auth.sessions)
 THEN RAISE EXCEPTION 'preference_install_verification_failed'; END IF;
END $post$;`;
}
export function prepare({projectRef,baselineSql}) {
 assert.equal(projectRef,PROJECT,'staging target required');
 assert.equal(hash(baselineSql),BASELINE,'qualified baseline verifier changed');
 assert.ok(baselineSql.startsWith('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n')&&baselineSql.endsWith('COMMIT;\n'));
 const baseline=baselineSql.slice(baselineSql.indexOf('\n')+1,-'COMMIT;\n'.length);
 const inventory=JSON.parse(read('../evidence/A17-INTEGRATION-INVENTORY-2026-12-13.json'));
 const tables=inventory.stagingCatalog.map(r=>r.schema_name+'.'+r.relation);
 assert.equal(tables.length,56); assert.ok(tables.every(t=>/^(public|private)\.[a-z_]+$/.test(t)));
 const settings=`SET LOCAL solapath.staging_project='${PROJECT}'; SET LOCAL solapath.staging_purpose='a17-communication-preferences-v1';`;
 // Baseline is revalidated inside the provider transaction before any DDL.
 const body=`SET LOCAL lock_timeout='3s';
LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${tables.join(',')} IN SHARE MODE;
${baseline}\n${settings}\n${additiveBody()}`;
 return {project_id:PROJECT,name:'a17_communication_preferences_candidate_v1',query:body,
 manifest:{status:'PREPARED_NOT_APPLIED',baselineSha256:BASELINE,querySha256:hash(body),providerTransactionRequired:true,
 newTables:['private.communication_preferences'],newSchemas:['preference_export_candidate'],newPublicRpc:'export_my_communication_preferences_v1',syntheticRows:4,
 existingExportFunctionsChanged:false,authWrites:false,dispatchInstalled:false,hostedAuthenticatedPass:false}};
}
