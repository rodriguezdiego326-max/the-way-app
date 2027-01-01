-- Fresh exclusive local database only; real Auth objects retained.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity WHERE backend_type='walsender')
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_subscription)
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_replication_slots)
 OR current_setting('wal_level') <> 'replica'
 OR current_setting('max_wal_senders') <> '0'
 OR current_setting('max_replication_slots') <> '0'
 OR current_setting('max_logical_replication_workers') <> '0'
 OR current_setting('cron.launch_active_jobs',true) IS DISTINCT FROM 'off'
 OR to_regclass('auth.users') IS NULL
 OR (SELECT count(*) FROM auth.users) <> 3
 OR EXISTS (SELECT 1 FROM auth.users WHERE is_anonymous IS DISTINCT FROM false)
 OR to_regclass('public.profiles') IS NOT NULL
 THEN RAISE EXCEPTION 'fixture_database_not_admitted'; END IF;
END $$;
-- Exact scratch-only networking/scheduler replacement; never on a hosted or reused DB.
DROP EXTENSION IF EXISTS pg_net CASCADE;
DROP EXTENSION IF EXISTS pg_cron CASCADE;
DROP EXTENSION IF EXISTS http CASCADE;
DROP EXTENSION IF EXISTS postgres_fdw CASCADE;
DROP EXTENSION IF EXISTS dblink CASCADE;
DROP EXTENSION IF EXISTS supabase_vault CASCADE;
DROP SCHEMA IF EXISTS storage CASCADE;
DROP SCHEMA IF EXISTS vault CASCADE;
DROP SCHEMA IF EXISTS cron CASCADE;
DROP SCHEMA IF EXISTS net CASCADE;
DROP PUBLICATION IF EXISTS supabase_realtime;
-- Use role postgres for app objects and earlier R3 model of grants. Real Auth stays.
GRANT USAGE ON SCHEMA auth TO postgres;
GRANT SELECT, REFERENCES, TRIGGER ON auth.users TO postgres;
GRANT SELECT ON auth.sessions TO postgres;
GRANT CREATE ON DATABASE postgres TO postgres;
ALTER DATABASE postgres SET search_path TO public, extensions;
SET ROLE postgres;
CREATE SCHEMA storage;
CREATE SCHEMA vault;
CREATE SCHEMA cron;
CREATE SCHEMA net;
CREATE PUBLICATION supabase_realtime;
SET search_path TO public, extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA public, storage, extensions TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false,
 file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id),
 name text NOT NULL, owner_id text, metadata jsonb, created_at timestamptz DEFAULT now(),
 updated_at timestamptz DEFAULT now(), UNIQUE(bucket_id,name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated, service_role;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
 SELECT (string_to_array(name,'/'))[1:greatest(cardinality(string_to_array(name,'/'))-1,0)]
$$;
-- No provider secret values stored. All secret inputs intentionally discarded.
CREATE TABLE vault.secrets (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE, description text);
CREATE VIEW vault.decrypted_secrets AS SELECT id,name,description, NULL::text AS decrypted_secret FROM vault.secrets;
CREATE FUNCTION vault.create_secret(secret text, name text DEFAULT NULL, description text DEFAULT '', key_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE new_id uuid;
BEGIN
 INSERT INTO vault.secrets(name,description) VALUES ($2,$3) RETURNING id INTO new_id;
 RETURN new_id;
END $$;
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

RESET ROLE;
