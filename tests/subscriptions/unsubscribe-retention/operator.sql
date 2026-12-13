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
