BEGIN;

-- Welcome email outbox. No network in profile transactions; sending starts disabled.
-- Existing completions and completions outside production are permanently suppressed.
-- SMTP has no idempotency key: ambiguous sends are terminal unknown, never retried.
LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE private.welcome_email_settings (
 id smallint PRIMARY KEY DEFAULT 1 CHECK(id=1),
 mode text NOT NULL DEFAULT 'disabled' CHECK(mode IN ('disabled','test_only','production')),
 test_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
INSERT INTO private.welcome_email_settings(id) VALUES(1);
CREATE TABLE private.welcome_email_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('welcome','test_en','test_es')),
 status text NOT NULL CHECK(status IN ('pending','claimed','sending','accepted','failed','unknown','suppressed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz,
 attempt_token uuid,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 resolved_at timestamptz,
 result_code text CHECK(result_code IN ('baseline','not_production','ineligible','accepted','rejected','unknown','claim_exhausted')),
 UNIQUE(user_id,kind)
);
CREATE INDEX welcome_email_jobs_pending_idx ON private.welcome_email_jobs(created_at,id) WHERE status IN ('pending','claimed','sending');
ALTER TABLE private.welcome_email_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.welcome_email_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.welcome_email_settings,private.welcome_email_jobs FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO private.welcome_email_jobs(user_id,kind,status,resolved_at,result_code)
 SELECT id,'welcome','suppressed',now(),'baseline' FROM public.profiles WHERE onboarding_completed IS TRUE;

CREATE FUNCTION private.queue_welcome_email() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_mode text;
BEGIN
 IF NEW.onboarding_completed IS NOT TRUE THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' THEN
   IF OLD.onboarding_completed IS TRUE THEN RETURN NEW; END IF;
 END IF;
 SELECT s.mode INTO v_mode FROM private.welcome_email_settings s WHERE id=1;
 INSERT INTO private.welcome_email_jobs(user_id,kind,status,resolved_at,result_code)
 VALUES(NEW.id,'welcome',CASE WHEN v_mode='production' THEN 'pending' ELSE 'suppressed' END,
 CASE WHEN v_mode='production' THEN NULL ELSE now() END,
 CASE WHEN v_mode='production' THEN NULL ELSE 'not_production' END)
 ON CONFLICT(user_id,kind) DO NOTHING;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION private.queue_welcome_email() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER queue_welcome_email AFTER INSERT OR UPDATE OF onboarding_completed ON public.profiles
 FOR EACH ROW EXECUTE FUNCTION private.queue_welcome_email();

-- This RPC creates only fixed-language previews for the configured account.
-- It never resets that account's automatic welcome record or onboarding state.
CREATE FUNCTION public.queue_welcome_email_test(p_language text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_user uuid; v_inserted integer;
BEGIN
 IF p_language IS NULL OR p_language NOT IN ('en','es') THEN RETURN false; END IF;
 SELECT test_user_id INTO v_user FROM private.welcome_email_settings WHERE id=1 AND mode='test_only' FOR SHARE;
 IF v_user IS NULL THEN RETURN false; END IF;
 INSERT INTO private.welcome_email_jobs(user_id,kind,status)
 VALUES(v_user,'test_'||p_language,'pending') ON CONFLICT(user_id,kind) DO NOTHING;
 GET DIAGNOSTICS v_inserted=ROW_COUNT;
 RETURN v_inserted=1;
END; $$;

CREATE FUNCTION public.claim_welcome_email() RETURNS TABLE(job_id uuid,attempt_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_mode text; v_test uuid;
BEGIN
 -- Recovery never authorizes a send, even when disabled.
 UPDATE private.welcome_email_jobs SET status='unknown',resolved_at=now(),result_code='unknown'
 WHERE status='sending' AND lease_until<now();
 UPDATE private.welcome_email_jobs SET status='failed',resolved_at=now(),result_code='claim_exhausted'
 WHERE status='claimed' AND lease_until<now() AND attempts>=3;
 SELECT mode,test_user_id INTO v_mode,v_test FROM private.welcome_email_settings WHERE id=1;
 IF v_mode IS NULL OR v_mode='disabled' THEN RETURN; END IF;
 RETURN QUERY
 WITH candidate AS (
 SELECT j.id FROM private.welcome_email_jobs j
 WHERE (j.status='pending' OR (j.status='claimed' AND j.lease_until<now())) AND j.attempts<3
 AND ((v_mode='production' AND j.kind='welcome') OR (v_mode='test_only' AND j.user_id=v_test AND j.kind IN ('test_en','test_es')))
 ORDER BY j.created_at,j.id FOR UPDATE SKIP LOCKED LIMIT 1
 )
 UPDATE private.welcome_email_jobs j SET status='claimed',attempts=j.attempts+1,
 attempt_token=gen_random_uuid(),lease_until=now()+interval '90 seconds'
 FROM candidate c WHERE j.id=c.id RETURNING j.id,j.attempt_token;
END; $$;

-- Atomically consume the right to send. A repeated authorization returns no row.
-- Recipient is read only from confirmed auth email, never caller-supplied data.
CREATE FUNCTION public.authorize_welcome_email(p_job_id uuid,p_attempt_token uuid)
RETURNS TABLE(recipient text,language text,is_test boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE j private.welcome_email_jobs%ROWTYPE; v_mode text; v_test uuid; v_email text; v_lang text; v_complete boolean;
BEGIN
 SELECT mode,test_user_id INTO v_mode,v_test FROM private.welcome_email_settings WHERE id=1 FOR SHARE;
 IF v_mode IS NULL OR v_mode='disabled' THEN RETURN; END IF;
 SELECT * INTO j FROM private.welcome_email_jobs WHERE id=p_job_id FOR UPDATE;
 IF NOT FOUND OR j.status<>'claimed' OR j.attempt_token IS DISTINCT FROM p_attempt_token OR j.lease_until<=now() THEN RETURN; END IF;
 IF NOT ((v_mode='production' AND j.kind='welcome') OR
 (v_mode='test_only' AND j.user_id=v_test AND j.kind IN ('test_en','test_es'))) THEN RETURN; END IF;
 SELECT u.email,p.app_language,p.onboarding_completed INTO v_email,v_lang,v_complete
 FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id
 WHERE u.id=j.user_id AND u.email_confirmed_at IS NOT NULL AND (u.banned_until IS NULL OR u.banned_until<=now());
 IF v_email IS NULL OR v_email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$'
 OR (j.kind='welcome' AND v_complete IS DISTINCT FROM true) THEN
 UPDATE private.welcome_email_jobs SET status='suppressed',result_code='ineligible',resolved_at=now() WHERE id=j.id;
 RETURN;
 END IF;
 UPDATE private.welcome_email_jobs SET status='sending',lease_until=now()+interval '90 seconds' WHERE id=j.id;
 RETURN QUERY SELECT v_email,CASE WHEN j.kind='test_es' THEN 'es' WHEN j.kind='test_en' THEN 'en' WHEN v_lang='es' THEN 'es' ELSE 'en' END,j.kind<>'welcome';
END; $$;

CREATE FUNCTION public.record_welcome_email(p_job_id uuid,p_attempt_token uuid,p_outcome text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_count integer;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('accepted','failed','unknown') THEN RETURN false; END IF;
 UPDATE private.welcome_email_jobs SET status=p_outcome,resolved_at=now(),
 result_code=CASE WHEN p_outcome='failed' THEN 'rejected' ELSE p_outcome END
 WHERE id=p_job_id AND attempt_token=p_attempt_token AND status='sending';
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count=1;
END; $$;
REVOKE ALL ON FUNCTION public.queue_welcome_email_test(text),public.claim_welcome_email(),
 public.authorize_welcome_email(uuid,uuid),public.record_welcome_email(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.queue_welcome_email_test(text),public.claim_welcome_email(),
 public.authorize_welcome_email(uuid,uuid),public.record_welcome_email(uuid,uuid,text) TO service_role;

COMMIT;
