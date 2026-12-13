"""Build review-only SQL. Never applies it or invokes a hosted connection."""
from pathlib import Path
import json,hashlib
p=Path(__file__).parent
adapter=(p/'dependency-adapter.sql').read_text();adapter=adapter[adapter.index('create table private.communication_drafts'):]
names=['communication_email_address_hash','communication_email_eligible','communication_email_revoke_preference','communication_capture_audit','communication_owner_test_guard_transition','communication_branded_owner_unsubscribe','communication_email_test_unsubscribe']
pre="""-- REVIEW CANDIDATE ONLY. Target staging axlfbhiedcrefyffmfvs; not authorized/applied.
-- No row cleanup, send endpoint, scheduler, login or credentials.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='5s';SET LOCAL idle_in_transaction_session_timeout='30s';
DO $preflight$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('unsubscribe_retention_candidate','retention_operator_api'))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('retention_operator','retention_executor'))
 THEN RAISE EXCEPTION 'retention_object_collision';END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('private','public') AND p.proname IN (NAMES)) THEN RAISE EXCEPTION 'communications_function_collision';END IF;
 IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='private' AND tablename='communication_email_unsubscribe_tests') THEN RAISE EXCEPTION 'unexpected_retention_policy';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='private' AND c.relname='communication_email_unsubscribe_tests' AND c.relrowsecurity) THEN RAISE EXCEPTION 'target_rls_required';END IF;
END $preflight$;
""".replace('NAMES',','.join("'"+n+"'" for n in names))
# Resolve required relations/functions before any DDL. CREATE without IF NOT EXISTS refuses existing new objects.
pre+="SELECT 'auth.uid()'::regprocedure,'auth.users'::regclass,'public.profiles'::regclass,'private.communication_preferences'::regclass,'private.communication_email_enrollments'::regclass,'private.communication_email_unsubscribe_tests'::regclass;\n"
# All expected existing columns come from the read-only staging metadata review.
columns=json.loads((p/'dependency-hosted-review.json').read_text())['stagingColumns']
for r in columns:
 pre+="DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='%s.%s'::regclass AND attname='%s' AND NOT attisdropped AND format_type(atttypid,atttypmod)='%s') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;\n"%(r['schema'],r['name'],r['column'],r['type'])
parts=[pre,adapter]
for name in ['communication_capture_audit.sql','communication_owner_test_guard_transition.sql','communication_branded_owner_unsubscribe.sql','communication_email_test_unsubscribe.sql']:parts.append((p/name).read_text()+';')
parts.append('''CREATE TRIGGER communication_audit_branded_tests AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_capture_audit();
CREATE TRIGGER communication_owner_test_guard_branded AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_owner_test_guard_transition();
REVOKE ALL ON FUNCTION private.communication_email_address_hash(text),private.communication_email_eligible(uuid),private.communication_email_revoke_preference(),private.communication_capture_audit(),private.communication_owner_test_guard_transition(),private.communication_branded_owner_unsubscribe(text),public.communication_email_test_unsubscribe(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.communication_email_test_unsubscribe(text) TO service_role;
''')
parts.extend([(p/'candidate.sql').read_text(),(p/'operator.sql').read_text(),'COMMIT;\n'])
s='\n'.join(parts);(p/'staging-install.candidate.sql').write_text(s)
(p/'staging-package-manifest.json').write_text(json.dumps({'targetProject':'axlfbhiedcrefyffmfvs','approved':False,'applied':False,'installSha256':hashlib.sha256(s.encode()).hexdigest(),'sourceFiles':['dependency-adapter.sql','dependency-hosted-review.json','communication_capture_audit.sql','communication_owner_test_guard_transition.sql','communication_branded_owner_unsubscribe.sql','communication_email_test_unsubscribe.sql','candidate.sql','operator.sql']},indent=2)+'\n')
