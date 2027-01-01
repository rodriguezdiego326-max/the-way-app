-- Pinned disposable images only; actual Auth and Storage schema not replaced.
SET client_min_messages=warning;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS vault;
CREATE SCHEMA IF NOT EXISTS cron;
CREATE SCHEMA IF NOT EXISTS net;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
DO $$BEGIN IF NOT EXISTS(SELECT FROM pg_publication WHERE pubname='supabase_realtime') THEN EXECUTE 'CREATE PUBLICATION supabase_realtime';END IF;END$$;
ALTER DATABASE postgres SET search_path TO public, extensions;
SET search_path TO public, extensions;
GRANT USAGE ON SCHEMA extensions TO anon,authenticated,service_role,postgres;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE,SELECT ON SEQUENCES TO anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
DO $$BEGIN IF EXISTS(SELECT FROM pg_extension WHERE extname IN ('pg_cron','pg_net','http','postgres_fdw','dblink')) THEN RAISE EXCEPTION 'external capability present';END IF;END$$;
-- Inert catalog. No workers, no scheduler, never execute command strings.
CREATE TABLE cron.job (jobid bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, jobname text UNIQUE,
 schedule text, command text, active boolean NOT NULL DEFAULT false CHECK (NOT active));
CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE result bigint;
BEGIN
 INSERT INTO cron.job(jobname,schedule,command) VALUES ($1,$2,$3)
 ON CONFLICT(jobname) DO UPDATE SET schedule=excluded.schedule,command=excluded.command
 RETURNING jobid INTO result;
 RETURN result;
END $$;
CREATE FUNCTION cron.alter_job(job_id bigint, schedule text DEFAULT NULL, command text DEFAULT NULL,
 database text DEFAULT NULL, username text DEFAULT NULL, active boolean DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN UPDATE cron.job j SET schedule=coalesce($2,j.schedule),command=coalesce($3,j.command)
 WHERE j.jobid=$1; END $$;
-- Deliberate fail-closed test double. Even malicious URL cannot cause network I/O.
CREATE FUNCTION net.http_post(url text, body jsonb DEFAULT '{}', params jsonb DEFAULT '{}',
 headers jsonb DEFAULT '{}', timeout_milliseconds integer DEFAULT 1000)
RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture_external_dispatch_forbidden'; END $$;
REVOKE ALL ON SCHEMA vault, cron, net FROM PUBLIC, anon, authenticated, service_role;
