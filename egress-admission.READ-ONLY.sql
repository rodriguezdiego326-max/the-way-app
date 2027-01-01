-- Execute with psql -X -qAt after isolated DB socket identity verification,
-- both BEFORE actual service migrations and AFTER them, before any source replay.
-- Returns only allowlisted extension names and booleans; no credentials/queue rows.
SELECT 'extension='||extname FROM pg_extension
WHERE extname IN ('pg_cron','pg_net','http','postgres_fdw','dblink') ORDER BY extname;
SELECT 'native_net_namespace_objects='||
 (to_regclass('net.http_request_queue') IS NOT NULL OR
 to_regclass('net._http_response') IS NOT NULL OR
 EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net' AND p.proname IN ('http_get','http_post','worker_restart')));
SELECT 'native_cron_job='||(to_regclass('cron.job') IS NOT NULL);
SELECT 'webhook_namespace='||(to_regnamespace('supabase_functions') IS NOT NULL);
SELECT 'external_worker='||EXISTS(SELECT FROM pg_stat_activity WHERE backend_type ~* '(pg_net|pg_cron|net worker|cron scheduler)');
SELECT 'outbound_preload='||EXISTS(SELECT FROM regexp_split_to_table(current_setting('shared_preload_libraries'),',') v WHERE trim(v) ~ '(^|/)(pg_net|pg_cron|http|postgres_fdw|dblink)$');
-- Strict independent assertion. Do not modify roles, drop extension or turn off RLS.
DO $$BEGIN
 IF EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_cron','pg_net','http','postgres_fdw','dblink'))
 OR to_regclass('net.http_request_queue') IS NOT NULL OR to_regclass('net._http_response') IS NOT NULL
 OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='net' AND p.proname IN ('http_get','http_post','worker_restart'))
 OR EXISTS(SELECT FROM regexp_split_to_table(current_setting('shared_preload_libraries'),',') v WHERE trim(v) ~ '(^|/)(pg_net|pg_cron|http|postgres_fdw|dblink)$')
 OR to_regclass('cron.job') IS NOT NULL OR to_regnamespace('supabase_functions') IS NOT NULL
 OR EXISTS(SELECT FROM pg_stat_activity WHERE backend_type ~* '(pg_net|pg_cron|net worker|cron scheduler)')
 THEN RAISE EXCEPTION 'fixture outbound capability present'; END IF;
END$$;
