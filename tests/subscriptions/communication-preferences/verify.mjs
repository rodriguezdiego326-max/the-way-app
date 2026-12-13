import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const hash=s=>createHash('sha256').update(s).digest('hex');
const tables=JSON.parse(read('../evidence/A17-INTEGRATION-INVENTORY-2026-12-13.json')).stagingCatalog.map(r=>r.schema_name+'.'+r.relation);
assert.equal(tables.length,56); assert.ok(tables.every(t=>/^(public|private)\.[a-z_]+$/.test(t)));
// Hashes only; no row contents leave the database. Exact retained-table list is fixed.
export const retainedQuery=`SELECT jsonb_build_object(
 'rows',(SELECT jsonb_agg(x ORDER BY relation) FROM (${tables.map(t=>`SELECT '${t}' AS relation,count(*) AS count,encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),'[]'::jsonb)::text,'UTF8')),'hex') AS digest FROM ${t} r`).join(' UNION ALL ')}) x),
 'functions',(SELECT coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'args',pg_get_function_identity_arguments(p.oid),'definition',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'),'acl',p.proacl::text,'owner',p.proowner::regrole::text) ORDER BY n.nspname,p.proname,p.oid),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.prokind='f' AND p.proname<>'export_my_communication_preferences_v1'),
 'catalog',(SELECT jsonb_agg(jsonb_build_object('table',c.oid::regclass::text,'rls',c.relrowsecurity,'acl',c.relacl::text,'owner',c.relowner::regrole::text,'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'required',a.attnotnull) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),'constraints',(SELECT jsonb_agg(pg_get_constraintdef(k.oid) ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid=c.oid),'policies',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.polname) FROM pg_policy p WHERE p.polrelid=c.oid),'triggers',(SELECT jsonb_agg(pg_get_triggerdef(t.oid) ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal)) ORDER BY c.oid::regclass::text) FROM pg_class c WHERE c.oid=ANY(ARRAY[${tables.map(t=>quote(t)+'::regclass').join(',')}]))
 ) AS retained_state`;
export function verificationSql(expected) {
 assert.ok(expected && Array.isArray(expected.rows)&&expected.rows.length===56&&Array.isArray(expected.functions)&&Array.isArray(expected.catalog));
 const body=read('./projection.sql').split(' AS $$')[1].split('$$;')[0];
 return `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout='45s';
DO $verify$ BEGIN
 IF (${retainedQuery.replace('SELECT jsonb_build_object(','SELECT jsonb_build_object(').replace(' AS retained_state','')}) IS DISTINCT FROM ${quote(JSON.stringify(expected))}::jsonb THEN RAISE EXCEPTION 'retained_v7_changed'; END IF;
 IF (SELECT count(*) FROM auth.users)<>3 OR EXISTS(SELECT FROM auth.sessions) OR EXISTS(SELECT FROM auth.refresh_tokens) THEN RAISE EXCEPTION 'auth_state_changed'; END IF;
 IF EXISTS(SELECT FROM ((SELECT u.email,p.channel,p.opted_in,p.updated_at FROM private.communication_preferences p JOIN auth.users u ON u.id=p.profile_id EXCEPT
 SELECT * FROM (VALUES ('solapath-qualification-v2-a17-a@example.invalid','email',false,'2026-12-01T12:00:00Z'::timestamptz),('solapath-qualification-v2-a17-a@example.invalid','in_app',false,'2026-12-01T12:00:00Z'::timestamptz),('solapath-qualification-v2-a17-a@example.invalid','push',true,'2026-12-01T12:00:00Z'::timestamptz),('solapath-qualification-v2-a17-b@example.invalid','email',true,'2026-12-01T12:00:00Z'::timestamptz)) v) ) bad)
 OR (SELECT count(*) FROM private.communication_preferences)<>4 THEN RAISE EXCEPTION 'preference_fixture_changed'; END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) r WHERE has_table_privilege(r,'private.communication_preferences','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.communication_preferences'::regclass)
 OR EXISTS(SELECT FROM pg_policy WHERE polrelid='private.communication_preferences'::regclass)
 OR EXISTS(SELECT FROM pg_trigger WHERE tgrelid='private.communication_preferences'::regclass AND NOT tgisinternal)
 THEN RAISE EXCEPTION 'preference_permissions_changed'; END IF;
 IF (SELECT array_agg(attname||':'||format_type(atttypid,atttypmod)||':'||attnotnull::text ORDER BY attnum) FROM pg_attribute WHERE attrelid='private.communication_preferences'::regclass AND attnum>0 AND NOT attisdropped) IS DISTINCT FROM ARRAY['profile_id:uuid:true','channel:text:true','opted_in:boolean:true','updated_at:timestamp with time zone:true']
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='private.communication_preferences'::regclass AND contype<>'n')<>3
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.communication_preferences'::regclass AND contype='c' AND pg_get_constraintdef(oid)=${quote("CHECK ((channel = ANY (ARRAY['in_app'::text, 'email'::text, 'push'::text])))")})
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.communication_preferences'::regclass AND contype='p' AND conkey=ARRAY[1,2]::smallint[])
 OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='private.communication_preferences'::regclass AND contype='f' AND confrelid='auth.users'::regclass AND conkey=ARRAY[1]::smallint[] AND confdeltype='c')
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace='preference_export_candidate'::regnamespace)<>1
 OR (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='export_my_communication_preferences_v1')<>1
 THEN RAISE EXCEPTION 'preference_schema_changed'; END IF;
 IF NOT EXISTS(SELECT FROM pg_proc WHERE oid='preference_export_candidate.export_preferences()'::regprocedure AND prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=pg_catalog'] AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${hash(body)}')
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='public.export_my_communication_preferences_v1()'::regprocedure AND NOT prosecdef AND proowner='postgres'::regrole AND proconfig=ARRAY['search_path=""'] AND prosrc='SELECT preference_export_candidate.export_preferences()')
 THEN RAISE EXCEPTION 'preference_function_changed'; END IF;
 IF NOT has_function_privilege('authenticated','public.export_my_communication_preferences_v1()','EXECUTE')
 OR EXISTS(SELECT FROM unnest(ARRAY['anon','service_role']) r WHERE has_function_privilege(r,'public.export_my_communication_preferences_v1()','EXECUTE') OR has_function_privilege(r,'preference_export_candidate.export_preferences()','EXECUTE'))
 THEN RAISE EXCEPTION 'preference_rpc_grants_changed'; END IF;
END $verify$;
SELECT 'preference_install_independently_verified' AS classification,clock_timestamp() AS checked_at;
COMMIT;`;
}
