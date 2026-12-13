-- V5 catalog-only observation. No application rows or function invocations.
-- Historical catalog queries remain unchanged for their pinned assemblers.
select jsonb_build_object(
'observed_at_utc', clock_timestamp(),
'tables', coalesce((select jsonb_agg(jsonb_build_object(
 'schema',n.nspname,'table',c.relname,'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'owner',pg_get_userbyid(c.relowner),
 'direct_privileges',(select jsonb_object_agg(r,has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')) from unnest(ARRAY['anon','authenticated','service_role']) r),
 'anon_select',has_table_privilege('anon',c.oid,'SELECT'),
 'authenticated_select',has_table_privilege('authenticated',c.oid,'SELECT'),
 'authenticated_schema_usage',has_schema_privilege('authenticated',n.oid,'USAGE'),
 'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'nullable',not a.attnotnull,'anon_select',has_column_privilege('anon',c.oid,a.attnum,'SELECT'),'authenticated_select',has_column_privilege('authenticated',c.oid,a.attnum,'SELECT')) order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
 'primary_key',coalesce((select jsonb_agg(a.attname order by k.ord) from pg_constraint pk cross join lateral unnest(pk.conkey) with ordinality k(attnum,ord) join pg_attribute a on a.attrelid=pk.conrelid and a.attnum=k.attnum where pk.conrelid=c.oid and pk.contype='p'),'[]'::jsonb),
 'foreign_keys',coalesce((select jsonb_agg(jsonb_build_object('column',a.attname,'target_schema',rn.nspname,'target_table',rc.relname,'target_column',ra.attname) order by a.attname,rn.nspname,rc.relname,ra.attname) from pg_constraint f join pg_class rc on rc.oid=f.confrelid join pg_namespace rn on rn.oid=rc.relnamespace cross join lateral unnest(f.conkey,f.confkey) k(attnum,refnum) join pg_attribute a on a.attrelid=f.conrelid and a.attnum=k.attnum join pg_attribute ra on ra.attrelid=f.confrelid and ra.attnum=k.refnum where f.conrelid=c.oid and f.contype='f'),'[]'::jsonb),
 'policies',coalesce((select jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,'roles',(select jsonb_agg(case when r.oid=0 then 'public' else pg_get_userbyid(r.oid) end) from unnest(p.polroles) r(oid)),'using_expression',pg_get_expr(p.polqual,p.polrelid)) order by p.polname) from pg_policy p where p.polrelid=c.oid),'[]'::jsonb)
 ) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','billing_candidate') and c.relkind in ('r','p','v','m')),'[]'::jsonb),
'functions', coalesce((select jsonb_agg(jsonb_build_object(
 'schema',n.nspname,'name',p.proname,'signature',p.oid::regprocedure::text,
 'argument_types',oidvectortypes(p.proargtypes),'argument_count',p.pronargs,
 'return_type',format_type(p.prorettype,null),'returns_set',p.proretset,
 'owner',pg_get_userbyid(p.proowner),'language',l.lanname,
 'volatility',p.provolatile,'security_definer',p.prosecdef,'configuration',p.proconfig,
 'body_sha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),
 'public_execute',exists(select from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE'),
 'anonymous_execute',has_function_privilege('anon',p.oid,'EXECUTE'),
 'authenticated_execute',has_function_privilege('authenticated',p.oid,'EXECUTE'),
 'service_execute',has_function_privilege('service_role',p.oid,'EXECUTE'),
 'authenticated_schema_usage',has_schema_privilege('authenticated',n.oid,'USAGE')
 ) order by n.nspname,p.proname,p.oid::regprocedure::text)
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_language l on l.oid=p.prolang
 where (n.nspname,p.proname) in (
 ('public','export_my_push_records_v1'),('public','export_my_billing_records_v1'),('private','staging_export_actor'),
 ('private','billing_require_active_actor'),('private','is_family_account_member'),
 ('billing_candidate','check_active_session'))),'[]'::jsonb)
) as inventory;
