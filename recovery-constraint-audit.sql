-- REVIEW ONLY: read-only synthetic logical-restore proof for one known CHECK.
-- The constraint is frozen in published migration
-- 20261116015716_build154_push_token_validation_fix.sql.
-- Require the same identity and exact catalog metadata, plus the narrow
-- predicate grammar separately; never alter a constraint to make a test pass.
SELECT coalesce(jsonb_agg(jsonb_build_object(
  'schema',n.nspname,'table',r.relname,'name',c.conname,
  'definition_digest',md5(pg_get_constraintdef(c.oid)),
  'expression',pg_get_expr(c.conbin,c.conrelid,false),
  'context',jsonb_build_object(
    'server_version',current_setting('server_version_num'),
    'search_path',current_setting('search_path'),
    'builtin_text',token_col.atttypid='pg_catalog.text'::regtype,
    'database',jsonb_build_object('encoding',db.encoding,'provider',db.datlocprovider,
             'collate',db.datcollate,'ctype',db.datctype,'locale',db.datlocale,
             'icu_rules',db.daticurules,'version',db.datcollversion),
    'column_collation',jsonb_build_object('schema',cn.nspname,'name',co.collname,
             'provider',co.collprovider,'deterministic',co.collisdeterministic,
             'encoding',co.collencoding,'collate',co.collcollate,'ctype',co.collctype,
             'locale',co.colllocale,'icu_rules',co.collicurules,'version',co.collversion)
  ),
  'metadata',jsonb_build_object(
    'type',c.contype,'deferrable',c.condeferrable,'deferred',c.condeferred,
    'validated',c.convalidated,'local',c.conislocal,'inherit_count',c.coninhcount,
    'no_inherit',c.connoinherit,'no_parent',c.conparentid=0,
    'no_index',c.conindid=0,'no_referenced_relation',c.confrelid=0,
    'no_referenced_columns',c.confkey IS NULL,
    'no_fk_ops',c.conpfeqop IS NULL AND c.conppeqop IS NULL AND c.conffeqop IS NULL,
    'no_exclusion_ops',c.conexclop IS NULL,
    'columns',coalesce((
       SELECT jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull)
                        ORDER BY k.ord)
       FROM unnest(c.conkey) WITH ORDINALITY k(attnum,ord)
       JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum AND NOT a.attisdropped
    ),'[]'::jsonb)
  )
) ORDER BY c.conname),'[]'::jsonb)
FROM pg_constraint c
JOIN pg_class r ON r.oid=c.conrelid
JOIN pg_namespace n ON n.oid=r.relnamespace
JOIN pg_attribute token_col ON token_col.attrelid=r.oid AND token_col.attname='token' AND NOT token_col.attisdropped
JOIN pg_collation co ON co.oid=token_col.attcollation
JOIN pg_namespace cn ON cn.oid=co.collnamespace
JOIN pg_database db ON db.datname=current_database()
WHERE n.nspname='public' AND r.relname='push_devices' AND c.conname='push_devices_token_check';
