import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {verificationSql as preferenceVerification} from '../communication-preferences/verify.mjs';
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
export function verificationSql(expected){
 const baseline=preferenceVerification(expected).replace("p.proname<>'export_my_communication_preferences_v1'", "p.proname NOT IN ('export_my_communication_preferences_v1','export_my_communication_email_history_v1')");
 const body=read('./projection.sql').split(' AS $$')[1].split('$$;')[0];
 const bodyHash=createHash('sha256').update(body).digest('hex');
 const rules=[
 ['communication_email_enrollments',['profile_id:uuid:true','generation:uuid:true','address_hash:text:true','enrolled_at:timestamp with time zone:true','revoked_at:timestamp with time zone:false'],3,'address_hash'],
 ['communication_email_unsubscribe_tests',['profile_id:uuid:true','token_hash:text:true','generation:uuid:true','issued_at:timestamp with time zone:true','expires_at:timestamp with time zone:true','used_at:timestamp with time zone:false'],4,'token_hash']
 ];
 const schemaChecks=rules.map(([table,columns,count,hashField])=>`
 IF NOT EXISTS(SELECT FROM pg_class WHERE oid='private.${table}'::regclass AND relrowsecurity AND relowner='postgres'::regrole)
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid='private.${table}'::regclass)
 OR EXISTS(SELECT FROM pg_trigger WHERE tgrelid='private.${table}'::regclass AND NOT tgisinternal)
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_table_privilege(r,'private.${table}','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 OR (SELECT array_agg(attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull::text ORDER BY attnum) FROM pg_attribute WHERE attrelid='private.${table}'::regclass AND attnum>0 AND NOT attisdropped) IS DISTINCT FROM ARRAY[${columns.map(quote).join(',')}]
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='private.${table}'::regclass AND contype<>'n')<>${count}
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.${table}'::regclass AND contype='p' AND conkey=ARRAY[1]::smallint[])
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.${table}'::regclass AND contype='f' AND conkey=ARRAY[1]::smallint[] AND confrelid='auth.users'::regclass AND confdeltype='c')
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.${table}'::regclass AND contype='c' AND pg_get_constraintdef(oid)=${quote('CHECK ((length('+hashField+') = 64))')})
 THEN RAISE EXCEPTION 'email_history_schema_changed'; END IF;`).join('\n');
 const checks=`DO $email_verify$ BEGIN
 ${schemaChecks}
 IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.communication_email_unsubscribe_tests'::regclass AND contype='u' AND conkey=ARRAY[2]::smallint[])
 OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p'))<>59
 THEN RAISE EXCEPTION 'email_history_catalog_changed'; END IF;
 IF (SELECT count(*) FROM private.communication_email_enrollments)<>2 OR (SELECT count(*) FROM private.communication_email_unsubscribe_tests)<>2
 OR EXISTS(SELECT FROM private.communication_email_enrollments e JOIN auth.users u ON u.id=e.profile_id WHERE
 u.email NOT IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid')
 OR e.generation<>'00000000-0000-4000-8000-000000000501'::uuid
 OR e.address_hash<>repeat(CASE WHEN u.email LIKE '%-a@%' THEN 'a' ELSE 'b' END,64)
 OR e.enrolled_at<>'2026-12-01T12:00:00Z'::timestamptz
 OR e.revoked_at IS DISTINCT FROM CASE WHEN u.email LIKE '%-b@%' THEN '2026-12-02T12:00:00Z'::timestamptz ELSE NULL END)
 OR EXISTS(SELECT FROM private.communication_email_unsubscribe_tests t JOIN auth.users u ON u.id=t.profile_id WHERE
 u.email NOT IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid')
 OR t.generation<>'00000000-0000-4000-8000-000000000501'::uuid
 OR t.token_hash<>repeat(CASE WHEN u.email LIKE '%-a@%' THEN 'c' ELSE 'd' END,64)
 OR t.issued_at<>'2026-12-01T12:00:00Z'::timestamptz OR t.expires_at<>'2026-12-03T12:00:00Z'::timestamptz
 OR t.used_at IS DISTINCT FROM CASE WHEN u.email LIKE '%-b@%' THEN '2026-12-02T12:00:00Z'::timestamptz ELSE NULL END)
 THEN RAISE EXCEPTION 'email_history_fixture_changed'; END IF;
 IF (SELECT count(*) FROM pg_proc WHERE pronamespace='email_history_export_candidate'::regnamespace)<>1
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_communication_email_history_v1')<>1
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='email_history_export_candidate.export_email_history()'::regprocedure AND prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=pg_catalog'] AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${bodyHash}')
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.export_my_communication_email_history_v1()'::regprocedure AND NOT prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""'] AND prosrc='SELECT email_history_export_candidate.export_email_history()')
 THEN RAISE EXCEPTION 'email_history_function_changed'; END IF;
 IF NOT has_schema_privilege('authenticated','email_history_export_candidate','USAGE')
 OR NOT has_function_privilege('authenticated','public.export_my_communication_email_history_v1()','EXECUTE')
 OR NOT has_function_privilege('authenticated','email_history_export_candidate.export_email_history()','EXECUTE')
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','service_role']) r WHERE has_function_privilege(r,'public.export_my_communication_email_history_v1()','EXECUTE') OR has_function_privilege(r,'email_history_export_candidate.export_email_history()','EXECUTE'))
 THEN RAISE EXCEPTION 'email_history_grants_changed'; END IF;
END $email_verify$;
SELECT 'email_history_install_independently_verified' AS classification,clock_timestamp() AS checked_at;
`;
 return baseline.replace("SELECT 'preference_install_independently_verified' AS classification,clock_timestamp() AS checked_at;",checks);
}
