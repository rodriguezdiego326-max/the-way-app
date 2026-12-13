-- OFFLINE RECOVERY REHEARSAL ONLY. Run by the recovery administrator before
-- allowing any operator session or recovered application access.
-- Never trust enabled flags recovered from a backup. Keep current holds intact.
BEGIN;
SET LOCAL statement_timeout='30s';
SET LOCAL lock_timeout='5s';
SET LOCAL idle_in_transaction_session_timeout='30s';
LOCK TABLE unsubscribe_retention_candidate.controls IN ACCESS EXCLUSIVE MODE;
-- Recreate exactly one disabled row even if the restored controls were malformed.
DELETE FROM unsubscribe_retention_candidate.controls;
INSERT INTO unsubscribe_retention_candidate.controls VALUES(false,false);
COMMIT;
