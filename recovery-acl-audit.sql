-- REVIEW ONLY. Read-only audit of synthetic source/restore scope.
-- Exact relation and routine names substituted from checksum-bound scope.json.
-- No credentials, records, ACL mutation, or production connection.
WITH
rels AS (
 SELECT c.oid, n.nspname::text AS schema_name, c.relname::text AS object_name,
        c.relowner AS owner_oid, c.relkind, c.relacl
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname||'.'||c.relname=ANY(__RELATIONS__)
),
routines AS (
 SELECT p.oid, n.nspname::text AS schema_name, p.proname::text AS object_name,
        pg_get_function_identity_arguments(p.oid) AS detail,
        p.proowner AS owner_oid, p.proacl
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname||'.'||p.proname=ANY(__ROUTINES__) AND p.prokind='f'
),
schemas AS (
 SELECT oid,nspname::text AS schema_name,nspowner AS owner_oid,nspacl
 FROM pg_namespace WHERE nspname IN ('auth','private','public')
),
cols AS (
 SELECT r.oid,r.schema_name,r.object_name,r.owner_oid,a.attnum,
        a.attname::text AS detail,a.attacl
 FROM rels r JOIN pg_attribute a ON a.attrelid=r.oid
 WHERE a.attnum>0 AND NOT a.attisdropped
),
roles AS (
 SELECT oid,rolname::text AS role_name,rolsuper,rolinherit,rolcreaterole,
        rolcreatedb,rolcanlogin,rolbypassrls FROM pg_roles
),
objects AS (
 SELECT 'relation'::text AS kind,schema_name,object_name,''::text AS detail,
        owner_oid,relacl IS NULL AS implicit,
        coalesce(relacl,acldefault(CASE WHEN relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,owner_oid)) AS a
 FROM rels
 UNION ALL
 SELECT 'column',schema_name,object_name,detail,owner_oid,attacl IS NULL,
        coalesce(attacl,acldefault('c',owner_oid)) FROM cols
 UNION ALL
 SELECT 'routine',schema_name,object_name,detail,owner_oid,proacl IS NULL,
        coalesce(proacl,acldefault('f',owner_oid)) FROM routines
 UNION ALL
 SELECT 'schema',schema_name,schema_name,'',owner_oid,nspacl IS NULL,
        coalesce(nspacl,acldefault('n',owner_oid)) FROM schemas
),
direct AS (
 SELECT jsonb_build_array(o.kind,o.schema_name,o.object_name,o.detail) AS id,
        pg_get_userbyid(o.owner_oid) AS owner, o.implicit,
        coalesce((
          SELECT jsonb_agg(jsonb_build_array(pg_get_userbyid(x.grantor),
                     CASE WHEN x.grantee=0 THEN NULL ELSE pg_get_userbyid(x.grantee) END,
                     x.privilege_type,x.is_grantable)
                 ORDER BY pg_get_userbyid(x.grantor),
                     CASE WHEN x.grantee=0 THEN NULL ELSE pg_get_userbyid(x.grantee) END NULLS FIRST,
                     x.privilege_type,x.is_grantable)
          FROM aclexplode(o.a) x
        ),'[]'::jsonb) AS grants
 FROM objects o
),
effective_rows AS (
 SELECT 'relation'::text AS kind,r.schema_name,r.object_name,''::text AS detail,u.role_name,p.priv,
        has_table_privilege(u.oid,r.oid,p.priv) AS allowed,
        has_table_privilege(u.oid,r.oid,p.priv||' WITH GRANT OPTION') AS grantable
 FROM rels r CROSS JOIN roles u CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(priv)
 UNION ALL
 SELECT 'column',c.schema_name,c.object_name,c.detail,u.role_name,p.priv,
        has_column_privilege(u.oid,c.oid,c.attnum,p.priv),
        has_column_privilege(u.oid,c.oid,c.attnum,p.priv||' WITH GRANT OPTION')
 FROM cols c CROSS JOIN roles u CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(priv)
 UNION ALL
 SELECT 'routine',f.schema_name,f.object_name,f.detail,u.role_name,'EXECUTE',
        has_function_privilege(u.oid,f.oid,'EXECUTE'),
        has_function_privilege(u.oid,f.oid,'EXECUTE WITH GRANT OPTION')
 FROM routines f CROSS JOIN roles u
 UNION ALL
 SELECT 'schema',s.schema_name,s.schema_name,'',u.role_name,p.priv,
        has_schema_privilege(u.oid,s.oid,p.priv),
        has_schema_privilege(u.oid,s.oid,p.priv||' WITH GRANT OPTION')
 FROM schemas s CROSS JOIN roles u CROSS JOIN unnest(ARRAY['USAGE','CREATE']) p(priv)
),
effective AS (
 SELECT jsonb_build_array(kind,schema_name,object_name,detail) AS id,
        count(*)::int AS checks,
        count(*) FILTER (WHERE allowed IS NULL OR grantable IS NULL)::int AS null_checks,
        encode(sha256(convert_to(jsonb_agg(jsonb_build_array(role_name,priv,allowed,grantable)
                  ORDER BY role_name,priv)::text,'UTF8')),'hex') AS digest
 FROM effective_rows
 GROUP BY kind,schema_name,object_name,detail
),
default_acl AS (
 SELECT pg_get_userbyid(d.defaclrole) AS owner, n.nspname::text AS schema_name,
        d.defaclobjtype::text AS object_type,
        coalesce((
          SELECT jsonb_agg(jsonb_build_array(pg_get_userbyid(x.grantor),
                      CASE WHEN x.grantee=0 THEN NULL ELSE pg_get_userbyid(x.grantee) END,
                      x.privilege_type,x.is_grantable)
                 ORDER BY pg_get_userbyid(x.grantor),
                      CASE WHEN x.grantee=0 THEN NULL ELSE pg_get_userbyid(x.grantee) END NULLS FIRST,
                      x.privilege_type,x.is_grantable)
          FROM aclexplode(d.defaclacl) x
        ),'[]'::jsonb) AS grants
 FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace
)
SELECT jsonb_build_object(
 'objects',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.id),'[]') FROM direct d),
 'effective',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.id),'[]') FROM effective e),
 'defaults',(SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.owner,d.schema_name NULLS FIRST,d.object_type),'[]') FROM default_acl d),
 'roles',(SELECT coalesce(jsonb_agg(to_jsonb(r)-'oid' ORDER BY r.role_name),'[]') FROM roles r),
 'memberships',(SELECT coalesce(jsonb_agg(jsonb_build_array(pg_get_userbyid(m.roleid),pg_get_userbyid(m.member),pg_get_userbyid(m.grantor),m.admin_option,m.inherit_option,m.set_option) ORDER BY pg_get_userbyid(m.roleid),pg_get_userbyid(m.member),pg_get_userbyid(m.grantor)),'[]') FROM pg_auth_members m)
);
