-- Staging only. Exact missing DDL from reviewed canonical Build 82 migration.
-- Intentionally no backfill or deletion: existing legacy undated walks stay intact.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='8s';
LOCK TABLE public.walks IN SHARE MODE;
DO $$
BEGIN
 IF public.billing_release_enabled() IS DISTINCT FROM false
 OR EXISTS(SELECT 1 FROM billing_candidate.customer_sandbox_window)
 OR EXISTS(SELECT 1 FROM billing_candidate.purchase_binding_config WHERE enabled IS DISTINCT FROM false)
 OR EXISTS(SELECT 1 FROM billing_candidate.feature_enforcement_config WHERE enabled IS DISTINCT FROM false)
 OR EXISTS(SELECT 1 FROM billing_candidate.grace_config WHERE enabled IS DISTINCT FROM false)
 OR (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.profiles)<>4
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' ORDER BY id::text),'UTF8')),'hex') FROM auth.users) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' ORDER BY id::text),'UTF8')),'hex') FROM public.profiles) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR to_regclass('public.idx_walks_user_date_unique') IS NOT NULL
 OR (SELECT count(*) FROM public.walks)<>3
 OR (SELECT encode(sha256(convert_to(string_agg(to_jsonb(w)::text,',' ORDER BY id::text),'UTF8')),'hex') FROM public.walks w) <> '1abbaf128884d59ff03edd89ee0a1f01c7fa0f6233effaf27d6456559cb8a736'
 OR EXISTS(SELECT 1 FROM public.walks WHERE walk_date IS NOT NULL)
 OR has_table_privilege('authenticated','public.walks','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('anon','public.walks','SELECT,INSERT,UPDATE,DELETE')
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.walks'::regclass)
 THEN RAISE EXCEPTION 'canonical_walk_baseline_drift'; END IF;
END $$;
CREATE UNIQUE INDEX idx_walks_user_date_unique ON public.walks(user_id, walk_date);
COMMIT;
