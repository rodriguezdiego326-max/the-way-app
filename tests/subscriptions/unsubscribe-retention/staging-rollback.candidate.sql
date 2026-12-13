-- REVIEW CANDIDATE ONLY. No broad CASCADE; refuses populated/newly-used state.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='5s';SET LOCAL idle_in_transaction_session_timeout='30s';
LOCK TABLE unsubscribe_retention_candidate.controls,unsubscribe_retention_candidate.holds,private.communication_drafts,private.communication_branded_owner_attempts,private.communication_audit_events,private.communication_owner_test_guard IN ACCESS EXCLUSIVE MODE;
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM unsubscribe_retention_candidate.controls WHERE enabled OR restore_ready)
 OR EXISTS(SELECT 1 FROM unsubscribe_retention_candidate.holds)
 OR EXISTS(SELECT 1 FROM private.communication_drafts)
 OR EXISTS(SELECT 1 FROM private.communication_branded_owner_attempts)
 OR EXISTS(SELECT 1 FROM private.communication_audit_events)
 OR EXISTS(SELECT 1 FROM private.communication_owner_test_guard)
 THEN RAISE EXCEPTION 'rollback_requires_unused_disabled_state';END IF;
END$$;
DO $$BEGIN EXECUTE format('GRANT retention_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);END$$;
SET LOCAL ROLE retention_executor;
DROP FUNCTION retention_operator_api.preview_batch(integer),retention_operator_api.run_batch(integer);
RESET ROLE;
DO $$BEGIN EXECUTE format('GRANT retention_executor TO %I WITH INHERIT FALSE, SET FALSE',current_user);END$$;
DROP SCHEMA retention_operator_api;
DROP POLICY retention_executor_read_tests ON private.communication_email_unsubscribe_tests;
DROP POLICY retention_executor_delete_tests ON private.communication_email_unsubscribe_tests;
DROP POLICY retention_executor_lock_tests ON private.communication_email_unsubscribe_tests;
REVOKE ALL ON private.communication_email_unsubscribe_tests,private.communication_branded_owner_attempts FROM retention_executor;
REVOKE USAGE ON SCHEMA private FROM retention_executor;
DROP FUNCTION unsubscribe_retention_candidate.preview_batch(integer),unsubscribe_retention_candidate.run_batch(integer),unsubscribe_retention_candidate.apply_plan(jsonb),unsubscribe_retention_candidate.plan(integer),unsubscribe_retention_candidate.require_bounded_context(),unsubscribe_retention_candidate.due(timestamptz,timestamptz,timestamptz,timestamptz);
DROP TABLE unsubscribe_retention_candidate.controls,unsubscribe_retention_candidate.holds;
DROP SCHEMA unsubscribe_retention_candidate;
DROP POLICY retention_executor_read_attempts ON private.communication_branded_owner_attempts;
DROP ROLE retention_operator,retention_executor;
DROP TRIGGER communication_email_revoke_preference ON private.communication_preferences;
DROP TRIGGER communication_audit_branded_tests ON private.communication_branded_owner_attempts;
DROP TRIGGER communication_owner_test_guard_branded ON private.communication_branded_owner_attempts;
DROP FUNCTION public.communication_email_test_unsubscribe(text),private.communication_branded_owner_unsubscribe(text),private.communication_capture_audit(),private.communication_owner_test_guard_transition(),private.communication_email_revoke_preference(),private.communication_email_eligible(uuid),private.communication_email_address_hash(text);
DROP TABLE private.communication_branded_owner_attempts;
DROP TABLE private.communication_drafts,private.communication_audit_events,private.communication_owner_test_guard;
COMMIT;
