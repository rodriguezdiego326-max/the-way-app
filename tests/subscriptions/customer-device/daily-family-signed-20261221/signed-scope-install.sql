-- Disposable signed qualification only. Not production or customer route DDL.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $$
BEGIN
 IF to_regnamespace('daily_family_signed_qa_20261221') IS NOT NULL
 OR public.billing_release_enabled() IS DISTINCT FROM false
 OR EXISTS(SELECT FROM billing_candidate.customer_sandbox_window)
 OR EXISTS(SELECT FROM billing_candidate.purchase_binding_config WHERE enabled IS DISTINCT FROM false)
 OR EXISTS(SELECT FROM billing_candidate.feature_enforcement_config WHERE enabled IS DISTINCT FROM false)
 OR EXISTS(SELECT FROM billing_candidate.grace_config WHERE enabled IS DISTINCT FROM false)
 OR (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.profiles)<>4
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') FROM auth.users) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') FROM public.profiles) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT count(*) FROM public.walks)<>3
 OR (SELECT encode(sha256(convert_to(string_agg(to_jsonb(w)::text,',' order by id::text),'UTF8')),'hex') FROM public.walks w) <> '1abbaf128884d59ff03edd89ee0a1f01c7fa0f6233effaf27d6456559cb8a736'
 OR NOT EXISTS(SELECT FROM pg_index WHERE indexrelid=to_regclass('public.idx_walks_user_date_unique') AND indisunique AND indisvalid AND indisready)
 OR has_table_privilege('authenticated','public.walks','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('anon','public.walks','SELECT,INSERT,UPDATE,DELETE')
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.walks'::regclass)
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='walks')<>1
 OR NOT EXISTS(SELECT FROM pg_policies WHERE schemaname='public' AND tablename='walks' AND policyname='a17_personal_read_walks' AND permissive='PERMISSIVE' AND cmd='SELECT')
 THEN RAISE EXCEPTION 'signed_scope_baseline_drift'; END IF;
END $$;
CREATE SCHEMA daily_family_signed_qa_20261221;
REVOKE ALL ON SCHEMA daily_family_signed_qa_20261221 FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA daily_family_signed_qa_20261221 TO authenticated;
CREATE TABLE daily_family_signed_qa_20261221.run (
 run_id uuid PRIMARY KEY, binding text NOT NULL CHECK(binding ~ '^[a-f0-9]{64}$'),
 marker text NOT NULL UNIQUE, opens_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 state text NOT NULL CHECK(state IN ('armed','preparing','active','closed')),
 day date NOT NULL, CHECK(expires_at>opens_at AND expires_at<=opens_at+interval '15 min'),
 family_a uuid, family_c uuid
);
CREATE TABLE daily_family_signed_qa_20261221.fixture (
 run_id uuid NOT NULL REFERENCES daily_family_signed_qa_20261221.run(run_id),
 slot text NOT NULL CHECK(slot IN ('a','b','c')), email text NOT NULL UNIQUE CHECK(email LIKE '%@example.invalid'),
 account uuid UNIQUE, session uuid UNIQUE, created_at timestamptz,
 passage text, PRIMARY KEY(run_id,slot),
 CHECK((slot='a' AND passage='Romans 8:28') OR (slot='b' AND passage='John 3:16') OR (slot='c' AND passage IS NULL)),
 CHECK((account IS NULL AND created_at IS NULL AND session IS NULL) OR (account IS NOT NULL AND created_at IS NOT NULL))
);
ALTER TABLE daily_family_signed_qa_20261221.run ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_family_signed_qa_20261221.fixture ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA daily_family_signed_qa_20261221 FROM PUBLIC,anon,authenticated,service_role;
-- Definer only for private scope/active session check; exact caller equality.
CREATE FUNCTION daily_family_signed_qa_20261221.allowed(p_account uuid,p_day date,p_passage text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(
 SELECT 1 FROM daily_family_signed_qa_20261221.run r
 JOIN daily_family_signed_qa_20261221.fixture f USING(run_id)
 JOIN auth.users u ON u.id=f.account AND u.email=f.email AND u.created_at=f.created_at
 JOIN public.profiles p ON p.id=f.account
 WHERE r.state='active' AND clock_timestamp()>=r.opens_at AND clock_timestamp()<r.expires_at
 AND f.slot IN ('a','b') AND f.account=p_account AND f.account=auth.uid()
 AND f.session::text=auth.jwt()->>'session_id'
 AND r.day=p_day AND f.passage=p_passage AND p.memory_enabled IS FALSE
 AND u.raw_app_meta_data->>'solapath_fixture'=r.marker
 AND billing_candidate.check_active_session(f.account,f.session) IS TRUE
 AND public.billing_release_enabled() IS FALSE
 AND NOT EXISTS(SELECT FROM billing_candidate.customer_sandbox_window)
 AND NOT EXISTS(SELECT FROM billing_candidate.purchase_binding_config WHERE enabled IS DISTINCT FROM false)
 AND NOT EXISTS(SELECT FROM billing_candidate.feature_enforcement_config WHERE enabled IS DISTINCT FROM false)
 AND NOT EXISTS(SELECT FROM billing_candidate.grace_config WHERE enabled IS DISTINCT FROM false)
 )
$$;
REVOKE ALL ON FUNCTION daily_family_signed_qa_20261221.allowed(uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION daily_family_signed_qa_20261221.allowed(uuid,date,text) TO authenticated;
GRANT SELECT,INSERT ON public.walks TO authenticated;
CREATE POLICY daily_family_signed_qa_read ON public.walks AS RESTRICTIVE FOR SELECT TO authenticated
 USING(daily_family_signed_qa_20261221.allowed(user_id,walk_date,passage_reference));
CREATE POLICY daily_family_signed_qa_insert ON public.walks AS PERMISSIVE FOR INSERT TO authenticated
 WITH CHECK(daily_family_signed_qa_20261221.allowed(user_id,walk_date,passage_reference) AND status='pending'
 AND reading_objective='Synthetic daily reading' AND observation_prompt='Synthetic observation' AND estimated_minutes=7
 AND started_at IS NULL AND finished_at IS NULL);
CREATE POLICY daily_family_signed_qa_insert_gate ON public.walks AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(daily_family_signed_qa_20261221.allowed(user_id,walk_date,passage_reference) AND status='pending'
 AND reading_objective='Synthetic daily reading' AND observation_prompt='Synthetic observation' AND estimated_minutes=7
 AND started_at IS NULL AND finished_at IS NULL);
COMMIT;
