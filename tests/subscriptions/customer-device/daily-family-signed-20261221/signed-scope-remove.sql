-- Remove only the disposable qualification scope after independent checks.
-- Preserve canonical Today index and original deny-by-default permissions.
BEGIN;
SET LOCAL lock_timeout='2s';
DO $$
BEGIN
 IF (SELECT count(*) FROM daily_family_signed_qa_20261221.run)<>1
 OR EXISTS(SELECT FROM daily_family_signed_qa_20261221.run WHERE state<>'closed')
 OR (SELECT count(*) FROM daily_family_signed_qa_20261221.fixture WHERE account IS NOT NULL AND session IS NOT NULL)<>3
 OR EXISTS(SELECT FROM auth.users u JOIN daily_family_signed_qa_20261221.fixture f ON u.id=f.account OR u.email=f.email)
 OR EXISTS(SELECT FROM public.profiles p JOIN daily_family_signed_qa_20261221.fixture f ON p.id=f.account)
 OR EXISTS(SELECT FROM auth.sessions s JOIN daily_family_signed_qa_20261221.fixture f ON s.user_id=f.account OR s.id=f.session)
 OR EXISTS(SELECT FROM public.family_profiles p JOIN daily_family_signed_qa_20261221.run r ON p.id IN(r.family_a,r.family_c) OR p.family_name IN(r.marker||'-a',r.marker||'-c'))
 OR EXISTS(SELECT FROM public.family_account_memberships m JOIN daily_family_signed_qa_20261221.run r ON m.family_profile_id IN(r.family_a,r.family_c))
 OR EXISTS(SELECT FROM public.family_invitations i JOIN daily_family_signed_qa_20261221.run r ON i.family_profile_id IN(r.family_a,r.family_c))
 OR (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.profiles)<>4
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') FROM auth.users) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') FROM public.profiles) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT count(*) FROM public.walks)<>3
 OR (SELECT encode(sha256(convert_to(string_agg(to_jsonb(w)::text,',' order by id::text),'UTF8')),'hex') FROM public.walks w) <> '1abbaf128884d59ff03edd89ee0a1f01c7fa0f6233effaf27d6456559cb8a736'
 OR NOT EXISTS(SELECT FROM pg_index WHERE indexrelid=to_regclass('public.idx_walks_user_date_unique') AND indisunique AND indisvalid AND indisready)
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='walks')<>4
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='walks' AND policyname IN('daily_family_signed_qa_read','daily_family_signed_qa_insert','daily_family_signed_qa_insert_gate','a17_personal_read_walks'))<>4
 OR public.billing_release_enabled() IS DISTINCT FROM FALSE
 OR EXISTS(SELECT FROM billing_candidate.customer_sandbox_window)
 THEN RAISE EXCEPTION 'scope_cleanup_refused'; END IF;
END $$;
REVOKE SELECT,INSERT ON public.walks FROM authenticated;
DROP POLICY daily_family_signed_qa_read ON public.walks;
DROP POLICY daily_family_signed_qa_insert ON public.walks;
DROP POLICY daily_family_signed_qa_insert_gate ON public.walks;
DROP FUNCTION daily_family_signed_qa_20261221.allowed(uuid,date,text);
DROP TABLE daily_family_signed_qa_20261221.fixture;
DROP TABLE daily_family_signed_qa_20261221.run;
DROP SCHEMA daily_family_signed_qa_20261221;
COMMIT;
