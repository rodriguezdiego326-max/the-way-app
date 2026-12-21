\set ON_ERROR_STOP on
-- Manufactured data only. Never install in a hosted project.
DO $$ BEGIN IF current_database()<>'solapath_multilineage_lab' THEN RAISE EXCEPTION 'disposable lab required'; END IF; END $$;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA billing_candidate;
REVOKE ALL ON SCHEMA auth,billing_candidate FROM PUBLIC;
CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_app_meta_data jsonb, deleted_at timestamptz, banned_until timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL,not_after timestamptz);
CREATE TABLE billing_candidate.staging_sandbox_membership_fixture(
 singleton boolean PRIMARY KEY CHECK(singleton), account_id uuid, started_at timestamptz, expires_at timestamptz,
 operator_until timestamptz NOT NULL, device_test_until timestamptz, device_started_at timestamptz, device_credentials_at timestamptz);
CREATE TABLE billing_candidate.purchase_binding_config(singleton bool PRIMARY KEY CHECK(singleton),enabled bool NOT NULL);
CREATE TABLE billing_candidate.feature_enforcement_config(singleton bool PRIMARY KEY CHECK(singleton),enabled bool NOT NULL);
CREATE TABLE billing_candidate.grace_config(singleton bool PRIMARY KEY CHECK(singleton),enabled bool NOT NULL,days integer NOT NULL,paid_only bool NOT NULL);
CREATE TABLE billing_candidate.customer_sandbox_window(singleton bool PRIMARY KEY CHECK(singleton),opens_at timestamptz NOT NULL,closes_at timestamptz NOT NULL);
CREATE TABLE billing_candidate.customer_sandbox_receipts(
 transaction_id text PRIMARY KEY,original_id text NOT NULL,account_id uuid NOT NULL,product_id text NOT NULL,
 purchased_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,signed_at timestamptz NOT NULL,invalidated bool NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE billing_candidate.notification_inbox(
 environment text NOT NULL,notification_id uuid NOT NULL,payload_hash text NOT NULL,signed_at timestamptz NOT NULL,
 notification_type text NOT NULL,kind text NOT NULL,original_transaction_id text,transaction_id text,
 received_at timestamptz NOT NULL,state text NOT NULL,available_at timestamptz NOT NULL,attempts integer NOT NULL,lease_token uuid,lease_until timestamptz,
 PRIMARY KEY(environment,notification_id));
CREATE TABLE billing_candidate.sandbox_retry_evidence(environment text NOT NULL,notification_id uuid NOT NULL,phase text NOT NULL,PRIMARY KEY(environment,notification_id));
CREATE TABLE billing_candidate.sandbox_family_grace(environment text NOT NULL,notification_id uuid NOT NULL,transaction_id text NOT NULL,renewal_signed timestamptz NOT NULL,deadline timestamptz NOT NULL,PRIMARY KEY(environment,notification_id));
-- Proposal authorization/frozen evidence is private and not created on the live schema.
CREATE TABLE billing_candidate.multilineage_review_policy(
 singleton bool PRIMARY KEY CHECK(singleton),account_id uuid NOT NULL,old_original text NOT NULL,new_original text NOT NULL,
 old_terminal_tx text NOT NULL,frozen jsonb NOT NULL, CHECK(old_original<>new_original));
REVOKE ALL ON ALL TABLES IN SCHEMA auth,billing_candidate FROM PUBLIC,anon,authenticated,service_role;
\ir source-writer.sql
