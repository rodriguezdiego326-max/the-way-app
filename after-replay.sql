DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_extension WHERE extname IN ('pg_cron','pg_net','http','postgres_fdw','dblink'))
 OR EXISTS (SELECT 1 FROM cron.job WHERE active)
 OR EXISTS (SELECT 1 FROM pg_foreign_server)
 OR EXISTS (SELECT 1 FROM pg_subscription)
 OR EXISTS (SELECT 1 FROM pg_replication_slots)
 OR EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE decrypted_secret IS NOT NULL)
 OR (SELECT count(*) FROM auth.users) <> 3
 OR EXISTS (SELECT 1 FROM auth.users WHERE is_anonymous IS DISTINCT FROM false)
 OR to_regclass('public.community_abuse_reports') IS NOT NULL
 OR to_regclass('private.community_service_restrictions') IS NOT NULL
 OR NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='activity_notifications')
 OR (SELECT count(*) FROM pg_publication_tables WHERE pubname='supabase_realtime') <> 1
 THEN RAISE EXCEPTION 'source_replay_not_admitted'; END IF;
END $$;
