-- Disposable fixture only, executed AS existing actual Storage table owner.
BEGIN;
DO $$BEGIN
 IF current_user<>'supabase_storage_admin' OR inet_server_addr() IS DISTINCT FROM '127.0.0.1'::inet OR inet_client_addr() IS DISTINCT FROM '127.0.0.1'::inet OR current_database()<>'postgres' OR
 NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_roles r ON r.oid=c.relowner WHERE n.nspname='storage' AND c.relname='objects' AND r.rolname=current_user AND c.relrowsecurity)
 THEN RAISE EXCEPTION 'fixture storage owner/RLS unavailable'; END IF;
END$$;
CREATE POLICY fixture_own_storage ON storage.objects FOR ALL TO authenticated USING(bucket_id='sermon-transcription-temp' AND fixture.actor_open(split_part(name,'/',1))) WITH CHECK(bucket_id='sermon-transcription-temp' AND fixture.actor_open(split_part(name,'/',1)));
CREATE POLICY fixture_owner_fence ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated USING(bucket_id='sermon-transcription-temp' AND fixture.actor_open(split_part(name,'/',1))) WITH CHECK(bucket_id='sermon-transcription-temp' AND fixture.actor_open(split_part(name,'/',1)));
CREATE TRIGGER fixture_storage_guard BEFORE INSERT OR UPDATE ON storage.objects FOR EACH ROW EXECUTE FUNCTION fixture.guard_storage();
COMMIT;
