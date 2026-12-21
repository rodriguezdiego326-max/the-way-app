-- ACTUAL STAGING ONLY; rollback-only rehearsal, intentionally not a migration.
-- Three transaction-local synthetic users; no signed sessions or network calls.
BEGIN;
DO $$ BEGIN
 IF to_regnamespace('today_walk_qa_20261221') IS NOT NULL OR
    public.billing_release_enabled() IS DISTINCT FROM false OR
    has_table_privilege('authenticated','public.walks','select') OR
    has_table_privilege('authenticated','public.walks','insert') OR
    (select count(*) from auth.users)<>4 OR (select count(*) from public.profiles)<>4 THEN
   RAISE EXCEPTION 'baseline drift'; END IF;
END $$;
CREATE SCHEMA today_walk_qa_20261221;
REVOKE ALL ON SCHEMA today_walk_qa_20261221 FROM public,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA today_walk_qa_20261221 TO authenticated;
CREATE TABLE today_walk_qa_20261221.scope(account uuid PRIMARY KEY, session uuid NOT NULL, day date NOT NULL, expires_at timestamptz NOT NULL);
ALTER TABLE today_walk_qa_20261221.scope ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE today_walk_qa_20261221.scope FROM public,anon,authenticated,service_role;
CREATE FUNCTION today_walk_qa_20261221.allowed(p_account uuid,p_day date) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM today_walk_qa_20261221.scope q
 JOIN auth.users u ON u.id=q.account
 JOIN auth.sessions s ON s.id=q.session AND s.user_id=q.account
 JOIN public.profiles p ON p.id=q.account
 WHERE q.account=p_account AND q.day=p_day AND auth.uid()=q.account
 AND auth.jwt()->>'session_id'=q.session::text
 AND u.raw_app_meta_data->>'solapath_fixture'='today-walk-rollback-20261221'
 AND clock_timestamp()<q.expires_at AND (s.not_after IS NULL OR s.not_after>clock_timestamp())
 AND billing_candidate.check_active_session(q.account,q.session) IS TRUE
 AND public.billing_release_enabled() IS FALSE)
$$;
REVOKE ALL ON FUNCTION today_walk_qa_20261221.allowed(uuid,date) FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION today_walk_qa_20261221.allowed(uuid,date) TO authenticated;
-- These uncommitted grants/policies are visible only to this transaction.
GRANT SELECT,INSERT ON public.walks TO authenticated;
CREATE POLICY today_walk_qa_select ON public.walks AS RESTRICTIVE FOR SELECT TO authenticated USING (today_walk_qa_20261221.allowed(user_id,walk_date));
CREATE POLICY today_walk_qa_insert ON public.walks FOR INSERT TO authenticated WITH CHECK (today_walk_qa_20261221.allowed(user_id,walk_date) AND status='pending' AND passage_reference in ('Romans 8:28','John 3:16'));
DO $exercise$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); sc uuid:=gen_random_uuid(); day date:='2026-12-21'; got int; denied bool; passed int:=0; phase text; actor uuid; sess uuid;
BEGIN
 INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES
 (a,'today-qa-'||a||'@example.invalid',jsonb_build_object('solapath_fixture','today-walk-rollback-20261221')),
 (b,'today-qa-'||b||'@example.invalid',jsonb_build_object('solapath_fixture','today-walk-rollback-20261221')),
 (c,'today-qa-'||c||'@example.invalid','{}');
 INSERT INTO public.profiles(id,display_name) VALUES(a,'Synthetic Today A'),(b,'Synthetic Today B'),(c,'Synthetic Today negative');
 INSERT INTO auth.sessions(id,user_id,not_after) VALUES(sa,a,clock_timestamp()+interval '1 hour'),(sb,b,clock_timestamp()+interval '1 hour'),(sc,c,clock_timestamp()+interval '1 hour');
 INSERT INTO today_walk_qa_20261221.scope VALUES(a,sa,day,clock_timestamp()+interval '3 min'),(b,sb,day,clock_timestamp()+interval '3 min');
 FOR phase IN SELECT unnest(ARRAY['a_create','b_create','a_read','b_read','wrong_session','unmarked','foreign_insert','wrong_date','wrong_passage','expired_session','expired_scope']) LOOP
  RESET ROLE;
  actor:=CASE WHEN phase='b_create' OR phase='b_read' THEN b WHEN phase='unmarked' THEN c ELSE a END;
  sess:=CASE WHEN phase='wrong_session' THEN sb WHEN actor=b THEN sb WHEN actor=c THEN sc ELSE sa END;
  IF phase='expired_session' THEN UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 min' WHERE id=sa;
  ELSIF phase='expired_scope' THEN UPDATE auth.sessions SET not_after=clock_timestamp()+interval '1 hour' WHERE id=sa; UPDATE today_walk_qa_20261221.scope SET expires_at=clock_timestamp()-interval '1 min' WHERE account=a; END IF;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor,'session_id',sess,'exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true);
  SET LOCAL ROLE authenticated;
  IF phase IN ('a_create','b_create','foreign_insert','wrong_date','wrong_passage') THEN
    denied:=false;
    BEGIN
      INSERT INTO public.walks(user_id,walk_date,passage_reference,reading_objective,observation_prompt,estimated_minutes,status)
      VALUES(CASE WHEN phase='foreign_insert' THEN b ELSE actor END,CASE WHEN phase='wrong_date' THEN day+1 ELSE day END,CASE WHEN phase='wrong_passage' THEN 'unapproved' WHEN actor=b THEN 'John 3:16' ELSE 'Romans 8:28' END,'Synthetic context','Synthetic observation',7,'pending');
    EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
    IF denied IS DISTINCT FROM (phase NOT IN ('a_create','b_create')) THEN RAISE EXCEPTION 'unexpected insert %',phase; END IF;
  ELSE
    -- Read only the synthetic fixture UUIDs, never the original four accounts.
    got:=0; denied:=false;
    BEGIN SELECT count(*) INTO got FROM public.walks WHERE user_id IN (a,b,c) AND walk_date=day;
    EXCEPTION WHEN insufficient_privilege THEN denied:=true; got:=0; END;
    IF phase IN ('a_read','b_read') AND denied THEN RAISE EXCEPTION 'unexpected active read denial %',phase; END IF;
    IF got IS DISTINCT FROM (CASE WHEN phase IN ('a_read','b_read') THEN 1 ELSE 0 END) THEN RAISE EXCEPTION 'unexpected read % %',phase,got; END IF;
  END IF;
  passed:=passed+1;
 END LOOP;
 RESET ROLE;
 IF passed<>11 THEN RAISE EXCEPTION 'incomplete rehearsal'; END IF;
 PERFORM set_config('solapath.today_walk_qa_passed',passed::text,true);
END $exercise$;
SELECT current_setting('solapath.today_walk_qa_passed')::int AS passed;
ROLLBACK;
