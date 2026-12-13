-- STAGING ONLY. Temporary role membership and all changes roll back.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='5s';SET LOCAL idle_in_transaction_session_timeout='30s';
GRANT retention_operator TO postgres WITH INHERIT FALSE,SET TRUE;
SET LOCAL ROLE retention_operator;
DO $$BEGIN
 BEGIN PERFORM retention_operator_api.run_batch(1);RAISE EXCEPTION 'gate_bypassed';EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'retention_activation_blocked' THEN RAISE;END IF;END;
 BEGIN PERFORM unsubscribe_retention_candidate.plan(1);RAISE EXCEPTION 'plan_exposed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 BEGIN UPDATE unsubscribe_retention_candidate.controls SET enabled=true;RAISE EXCEPTION 'control_write_allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END$$;
SELECT current_user AS tested_role,'gate_and_privilege_denials_passed' AS result;
ROLLBACK;
