-- Current export inventory: metadata only, including column-level SELECT privileges.
select jsonb_build_object(
'observed_at_utc', clock_timestamp(),
'tables', coalesce((select jsonb_agg(jsonb_build_object(
 'schema',n.nspname,'table',c.relname,'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,
 'anon_select',has_table_privilege('anon',c.oid,'SELECT'),
 'authenticated_select',has_table_privilege('authenticated',c.oid,'SELECT'),
 'authenticated_schema_usage',has_schema_privilege('authenticated',n.oid,'USAGE'),
 'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'nullable',not a.attnotnull,'anon_select',has_column_privilege('anon',c.oid,a.attnum,'SELECT'),'authenticated_select',has_column_privilege('authenticated',c.oid,a.attnum,'SELECT')) order by a.attnum) from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
 'primary_key',coalesce((select jsonb_agg(a.attname order by k.ord) from pg_constraint pk cross join lateral unnest(pk.conkey) with ordinality k(attnum,ord) join pg_attribute a on a.attrelid=pk.conrelid and a.attnum=k.attnum where pk.conrelid=c.oid and pk.contype='p'),'[]'::jsonb),
 'foreign_keys',coalesce((select jsonb_agg(jsonb_build_object('column',a.attname,'target_schema',rn.nspname,'target_table',rc.relname,'target_column',ra.attname) order by a.attname) from pg_constraint f join pg_class rc on rc.oid=f.confrelid join pg_namespace rn on rn.oid=rc.relnamespace cross join lateral unnest(f.conkey,f.confkey) k(attnum,refnum) join pg_attribute a on a.attrelid=f.conrelid and a.attnum=k.attnum join pg_attribute ra on ra.attrelid=f.confrelid and ra.attnum=k.refnum where f.conrelid=c.oid and f.contype='f'),'[]'::jsonb),
 'policies',coalesce((select jsonb_agg(jsonb_build_object('name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,'roles',(select jsonb_agg(case when r.oid=0 then 'public' else pg_get_userbyid(r.oid) end) from unnest(p.polroles) r(oid)),'using_expression',pg_get_expr(p.polqual,p.polrelid)) order by p.polname) from pg_policy p where p.polrelid=c.oid),'[]'::jsonb)
 ) order by n.nspname,c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','billing_candidate') and c.relkind in ('r','p','v','m')),'[]'::jsonb)
) as inventory;
