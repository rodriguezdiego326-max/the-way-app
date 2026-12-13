import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
export const PROJECT='axlfbhiedcrefyffmfvs';
export const BASELINE='6c52111093102fb1527fd554e73533009cf1f45db9f044f8b6d6c60769b30305';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
export function additiveBody() {
 return `SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='45s';
DO $guard$ BEGIN
 IF current_user<>'postgres' OR current_setting('solapath.staging_project',true) IS DISTINCT FROM '${PROJECT}'
 OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM 'a17-email-history-v1'
 THEN RAISE EXCEPTION 'email_history_staging_required'; END IF;
 IF to_regclass('private.communication_email_enrollments') IS NOT NULL
 OR to_regclass('private.communication_email_unsubscribe_tests') IS NOT NULL
 OR to_regnamespace('email_history_export_candidate') IS NOT NULL
 OR EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_communication_email_history_v1')
 THEN RAISE EXCEPTION 'email_history_install_collision'; END IF;
 IF (SELECT count(*) FROM auth.users)<>3 OR EXISTS(SELECT FROM auth.sessions)
 OR EXISTS(SELECT FROM auth.users WHERE email IS NULL OR email NOT IN
 ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid'))
 THEN RAISE EXCEPTION 'email_history_fixture_changed'; END IF;
END $guard$;
${read('./adapter.sql')}
${read('./projection.sql')}
CREATE FUNCTION public.export_my_communication_email_history_v1() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$SELECT email_history_export_candidate.export_email_history()$$;
REVOKE ALL ON FUNCTION public.export_my_communication_email_history_v1() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.export_my_communication_email_history_v1() TO authenticated;
INSERT INTO private.communication_email_enrollments(profile_id,generation,address_hash,enrolled_at,revoked_at)
 SELECT id,'00000000-0000-4000-8000-000000000501'::uuid,repeat(CASE WHEN email LIKE '%-a@%' THEN 'a' ELSE 'b' END,64),'2026-12-01T12:00:00Z'::timestamptz,
 CASE WHEN email LIKE '%-b@%' THEN '2026-12-02T12:00:00Z'::timestamptz ELSE NULL END
 FROM auth.users WHERE email IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid');
INSERT INTO private.communication_email_unsubscribe_tests(profile_id,token_hash,generation,issued_at,expires_at,used_at)
 SELECT id,repeat(CASE WHEN email LIKE '%-a@%' THEN 'c' ELSE 'd' END,64),'00000000-0000-4000-8000-000000000501'::uuid,
 '2026-12-01T12:00:00Z'::timestamptz,'2026-12-03T12:00:00Z'::timestamptz,
 CASE WHEN email LIKE '%-b@%' THEN '2026-12-02T12:00:00Z'::timestamptz ELSE NULL END
 FROM auth.users WHERE email IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid');
DO $post$ BEGIN
 IF (SELECT count(*) FROM private.communication_email_enrollments)<>2
 OR (SELECT count(*) FROM private.communication_email_unsubscribe_tests)<>2
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r CROSS JOIN unnest(ARRAY['private.communication_email_enrollments','private.communication_email_unsubscribe_tests']) t WHERE has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 OR EXISTS(SELECT FROM pg_trigger WHERE tgrelid=ANY(ARRAY['private.communication_email_enrollments'::regclass,'private.communication_email_unsubscribe_tests'::regclass]) AND NOT tgisinternal)
 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens)
 THEN RAISE EXCEPTION 'email_history_install_verification_failed'; END IF;
END $post$;`;
}
export function prepare({projectRef,baselineSql}) {
 assert.equal(projectRef,PROJECT,'staging target required');
 assert.equal(hash(baselineSql),BASELINE,'qualified baseline verifier changed');
 assert.ok(baselineSql.startsWith('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n')&&baselineSql.endsWith('COMMIT;'));
 const baseline=baselineSql.slice(baselineSql.indexOf('\n')+1,-'COMMIT;'.length);
 const inventory=JSON.parse(read('../evidence/A17-INTEGRATION-INVENTORY-2026-12-13.json'));
 const tables=[...inventory.stagingCatalog.map(r=>r.schema_name+'.'+r.relation),'private.communication_preferences'];
 assert.equal(tables.length,57); assert.ok(tables.every(t=>/^(public|private)\.[a-z_]+$/.test(t)));
 const settings=`SET LOCAL solapath.staging_project='${PROJECT}'; SET LOCAL solapath.staging_purpose='a17-email-history-v1';`;
 // Baseline is revalidated inside the provider transaction before any DDL.
 const body=`SET LOCAL lock_timeout='3s';
LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,${tables.join(',')} IN SHARE MODE;
${baseline}\n${settings}\n${additiveBody()}`;
 return {project_id:PROJECT,name:'a17_email_history_candidate_v1',query:body,
 manifest:{status:'PREPARED_NOT_APPLIED',baselineSha256:BASELINE,querySha256:hash(body),providerTransactionRequired:true,
 newTables:['private.communication_email_enrollments','private.communication_email_unsubscribe_tests'],newSchemas:['email_history_export_candidate'],newPublicRpc:'export_my_communication_email_history_v1',syntheticRows:4,
 existingExportFunctionsChanged:false,authWrites:false,dispatchInstalled:false,hostedAuthenticatedPass:false}};
}
