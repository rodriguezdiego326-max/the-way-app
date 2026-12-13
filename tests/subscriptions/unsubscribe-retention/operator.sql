-- DISPOSABLE TEST DATABASE ONLY. No login, credentials, API grant or hosted migration.
CREATE ROLE retention_operator NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA retention_operator_api;
REVOKE ALL ON SCHEMA retention_operator_api FROM PUBLIC,anon,authenticated,service_role;
-- Definer is the isolated installer/table owner. Hosted deployment requires a reviewed
-- dedicated execution owner; this does not qualify the installer's production privilege.
CREATE FUNCTION retention_operator_api.preview_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT unsubscribe_retention_candidate.preview_batch(batch_size)
$$;
CREATE FUNCTION retention_operator_api.run_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT unsubscribe_retention_candidate.run_batch(batch_size)
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA retention_operator_api FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA retention_operator_api TO retention_operator;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA retention_operator_api TO retention_operator;

-- Dedicated non-login execution owner for this isolated adapter.
CREATE ROLE retention_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA private,unsubscribe_retention_candidate,retention_operator_api TO retention_executor;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA unsubscribe_retention_candidate TO retention_executor;
GRANT SELECT,DELETE ON private.communication_email_unsubscribe_tests TO retention_executor;
-- PostgreSQL SHARE table locks require a write privilege. RLS allows SELECT only,
-- so these UPDATE grants permit locking but no row mutation by this identity.
GRANT SELECT,UPDATE ON unsubscribe_retention_candidate.controls,unsubscribe_retention_candidate.holds,private.communication_branded_owner_attempts TO retention_executor;
ALTER TABLE private.communication_branded_owner_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY retention_executor_read_tests ON private.communication_email_unsubscribe_tests FOR SELECT TO retention_executor USING(true);
CREATE POLICY retention_executor_delete_tests ON private.communication_email_unsubscribe_tests FOR DELETE TO retention_executor USING(true);
CREATE POLICY retention_executor_read_controls ON unsubscribe_retention_candidate.controls FOR SELECT TO retention_executor USING(true);
CREATE POLICY retention_executor_read_holds ON unsubscribe_retention_candidate.holds FOR SELECT TO retention_executor USING(true);
CREATE POLICY retention_executor_read_attempts ON private.communication_branded_owner_attempts FOR SELECT TO retention_executor USING(true);
-- Scoped, transactional owner handoff for a CREATEROLE non-superuser installer.
-- Candidate role names must be new; no existing membership is overwritten.
DO $$BEGIN EXECUTE format('GRANT retention_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);END$$;
GRANT CREATE ON SCHEMA retention_operator_api TO retention_executor;
ALTER FUNCTION retention_operator_api.preview_batch(integer) OWNER TO retention_executor;
ALTER FUNCTION retention_operator_api.run_batch(integer) OWNER TO retention_executor;
REVOKE CREATE ON SCHEMA retention_operator_api FROM retention_executor;
DO $$BEGIN EXECUTE format('GRANT retention_executor TO %I WITH INHERIT FALSE, SET FALSE',current_user);END$$;
-- FOR UPDATE row locking needs UPDATE privilege and a visible UPDATE policy.
-- WITH CHECK(false) prohibits writing a replacement row through that policy.
GRANT UPDATE ON private.communication_email_unsubscribe_tests TO retention_executor;
CREATE POLICY retention_executor_lock_tests ON private.communication_email_unsubscribe_tests FOR UPDATE TO retention_executor USING(true) WITH CHECK(false);
