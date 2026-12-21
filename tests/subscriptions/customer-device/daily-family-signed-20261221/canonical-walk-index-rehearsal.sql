-- Transaction-only: demonstrate missing canonical index then candidate protection.
-- Exact source migration blob 142c603ab0e2ecc5a538960ac075a3754a9365c9.
-- Do not run the historical backfill or DELETE from that migration.
BEGIN;
DO $$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); day date:='2026-12-21'; rejected boolean:=false; n int;
BEGIN
 IF public.billing_release_enabled() IS DISTINCT FROM false
 OR (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.profiles)<>4
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' ORDER BY id::text),'UTF8')),'hex') FROM auth.users) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' ORDER BY id::text),'UTF8')),'hex') FROM public.profiles) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR to_regclass('public.idx_walks_user_date_unique') IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.walks WHERE walk_date IS NOT NULL)
 THEN RAISE EXCEPTION 'baseline drift'; END IF;
 INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES (a,'canonical-rehearsal-'||a||'@example.invalid','{"solapath_fixture":"canonical-walk-index-rehearsal"}'),(b,'canonical-rehearsal-'||b||'@example.invalid','{"solapath_fixture":"canonical-walk-index-rehearsal"}');
 INSERT INTO public.profiles(id,display_name) VALUES(a,'Synthetic canonical A'),(b,'Synthetic canonical B');
 INSERT INTO public.walks(user_id,walk_date,passage_reference) VALUES (a,day,'Romans 8:28'),(a,day,'Romans 8:28');
 SELECT count(*) INTO n FROM public.walks WHERE user_id=a AND walk_date=day;
 IF n<>2 THEN RAISE EXCEPTION 'missing-index duplicate not reproduced'; END IF;
 -- Delete exactly one synthetic duplicate in this transaction only.
 DELETE FROM public.walks WHERE id=(SELECT id FROM public.walks WHERE user_id=a AND walk_date=day ORDER BY id LIMIT 1) AND user_id=a;
 EXECUTE 'CREATE UNIQUE INDEX idx_walks_user_date_unique ON public.walks(user_id,walk_date)';
 BEGIN
 INSERT INTO public.walks(user_id,walk_date,passage_reference) VALUES(a,day,'Romans 8:28');
 EXCEPTION WHEN unique_violation THEN rejected:=true; END;
 IF NOT rejected THEN RAISE EXCEPTION 'duplicate not rejected'; END IF;
 INSERT INTO public.walks(user_id,walk_date,passage_reference) VALUES (b,day,'John 3:16'),(a,day+1,'John 3:16'),(a,NULL,'Romans 8:28'),(a,NULL,'John 3:16');
 IF (SELECT count(*) FROM public.walks WHERE user_id=a AND walk_date=day)<>1 OR
    (SELECT count(*) FROM public.walks WHERE user_id=b AND walk_date=day)<>1 OR
    (SELECT count(*) FROM public.walks WHERE user_id=a AND walk_date=day+1)<>1 OR
    (SELECT count(*) FROM public.walks WHERE user_id=a AND walk_date IS NULL)<>2
 THEN RAISE EXCEPTION 'independent keys and NULL dates'; END IF;
 PERFORM set_config('solapath.canonical_walk_rehearsal','6',true);
END $$;
SELECT current_setting('solapath.canonical_walk_rehearsal')::int AS passed;
ROLLBACK;
