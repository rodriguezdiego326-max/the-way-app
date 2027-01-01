-- SELECT catalog metadata only. No locks requested and no rows of application data read.
WITH wanted(name,explicit_lock) AS (VALUES
('auth.users',false),
('private.app_admins',false),
('private.church_group_invites',true),
('private.church_member_invitations',true),
('public.accountability_relationships',true),
('public.activity_notifications',true),
('public.church_group_memberships',true),
('public.church_groups',true),
('public.church_memberships',true),
('public.church_prayer_items',true),
('public.church_profiles',true),
('public.church_studies',true),
('public.church_study_assignments',true),
('public.circle_check_ins',true),
('public.circle_invitations',true),
('public.circle_members',true),
('public.circle_sermon_discussions',true),
('public.circles',true),
('public.encouragements',true),
('public.family_account_memberships',true),
('public.family_invitations',true),
('public.family_journey_progress',true),
('public.family_members',true),
('public.family_prayer_updates',true),
('public.family_prayers',true),
('public.family_profiles',true),
('public.family_sermon_discussions',true),
('public.family_walks',true),
('public.group_discussions',true),
('public.prayer_acknowledgements',true),
('public.profiles',true),
('public.push_deliveries',false),
('public.push_devices',false),
('public.push_preferences',false),
('public.sermons',true),
('public.shared_prayers',true),
('public.shared_reflections',true),
('public.shared_scripture_studies',true)
), rel AS (
 SELECT w.*,c.oid,c.relkind,c.relispartition,c.relrowsecurity,c.relforcerowsecurity,
  pg_get_userbyid(c.relowner) owner, n.nspname,c.relname
 FROM wanted w JOIN pg_class c ON c.oid=to_regclass(w.name) JOIN pg_namespace n ON n.oid=c.relnamespace
), fks AS (
 SELECT con.conname,f.nspname||'.'||a.relname AS source,t.nspname||'.'||b.relname AS target,
  con.convalidated,con.condeferrable,
  EXISTS(SELECT 1 FROM rel WHERE oid=a.oid AND explicit_lock) AS source_locked,
  EXISTS(SELECT 1 FROM rel WHERE oid=b.oid AND explicit_lock) AS target_locked
 FROM pg_constraint con JOIN pg_class a ON a.oid=con.conrelid JOIN pg_namespace f ON f.oid=a.relnamespace
 JOIN pg_class b ON b.oid=con.confrelid JOIN pg_namespace t ON t.oid=b.relnamespace
 WHERE con.contype='f' AND (a.oid IN (SELECT oid FROM rel) OR b.oid IN (SELECT oid FROM rel))
), event_hooks AS (
 SELECT e.evtname,e.evtevent,e.evtenabled,e.evttags,pg_get_userbyid(e.evtowner) owner,
 n.nspname||'.'||p.proname AS routine, md5(pg_get_functiondef(p.oid)) AS function_hash
 FROM pg_event_trigger e JOIN pg_proc p ON p.oid=e.evtfoid JOIN pg_namespace n ON n.oid=p.pronamespace
), inheritance AS (
 SELECT p.oid::regclass::text parent,c.oid::regclass::text child
 FROM pg_inherits i JOIN pg_class p ON p.oid=i.inhparent JOIN pg_class c ON c.oid=i.inhrelid
 WHERE p.oid IN (SELECT oid FROM rel) OR c.oid IN (SELECT oid FROM rel)
), view_deps AS (
 SELECT DISTINCT r.name,n.nspname||'.'||c.relname AS dependent_view,c.relkind
 FROM rel r JOIN pg_depend d ON d.refclassid='pg_class'::regclass AND d.refobjid=r.oid
 JOIN pg_rewrite rw ON d.classid='pg_rewrite'::regclass AND d.objid=rw.oid
 JOIN pg_class c ON c.oid=rw.ev_class JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE c.relkind IN ('v','m') AND c.oid<>r.oid
)
SELECT jsonb_build_object(
 'server_version_num',current_setting('server_version_num'),
 'database',current_database(),'role',current_user,
 'settings',(SELECT jsonb_object_agg(name,setting||coalesce(' '||unit,'')) FROM pg_settings WHERE name IN ('statement_timeout','lock_timeout','idle_in_transaction_session_timeout','transaction_timeout','max_prepared_transactions','session_replication_role')),
 'relations',(SELECT jsonb_agg(to_jsonb(rel)-'oid' ORDER BY name) FROM rel),
 'fks',(SELECT coalesce(jsonb_agg(to_jsonb(fks) ORDER BY source,target,conname),'[]') FROM fks),
 'event_triggers',(SELECT coalesce(jsonb_agg(to_jsonb(event_hooks) ORDER BY evtname),'[]') FROM event_hooks),
 'inheritance',(SELECT coalesce(jsonb_agg(to_jsonb(inheritance) ORDER BY parent,child),'[]') FROM inheritance),
 'dependent_views',(SELECT coalesce(jsonb_agg(to_jsonb(view_deps) ORDER BY name,dependent_view),'[]') FROM view_deps),
 'extensions',(SELECT jsonb_object_agg(extname,extversion) FROM pg_extension),
 'prepared_transactions',(SELECT count(*) FROM pg_prepared_xacts WHERE database=current_database()),
 'storage_schema_present',to_regclass('storage.objects') IS NOT NULL
) AS metadata;
