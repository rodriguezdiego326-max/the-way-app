-- Review candidate for isolated Staging V2 only. Never apply to the regular
-- service without independently pinning its definitions. Preserve both RPCs,
-- privacy projections, owners, privileges, and existing Auth locks.
DO $guard$
DECLARE
  spec record; old_ddl text; needle text := ' SELECT coalesce(jsonb_agg(';
  position_at integer;
  admission text := E' IF private.billing_require_active_actor() IS DISTINCT FROM actor THEN\n  RAISE EXCEPTION ''export_authentication_required'' USING ERRCODE=''42501'';\n END IF;\n PERFORM 1 FROM public.profiles WHERE id=actor FOR KEY SHARE;\n IF NOT FOUND THEN RAISE EXCEPTION ''export_authentication_required'' USING ERRCODE=''42501''; END IF;\n';
BEGIN
  IF md5(pg_get_functiondef('private.billing_require_active_actor()'::regprocedure)) IS DISTINCT FROM '543799e7ff9a1d010cba749c6490712c'
     OR md5(pg_get_functiondef('billing_candidate.check_active_session(uuid,uuid)'::regprocedure)) IS DISTINCT FROM 'a10444aea6026ce925e69bdf75c9ab28'
  THEN RAISE EXCEPTION 'closure bridge drift'; END IF;
  FOR spec IN SELECT * FROM (VALUES
    ('email_history_export_candidate.export_email_history()','fb53fb4d4babc3bc2531cde5fd71a834'),
    ('preference_export_candidate.export_preferences()','dedde13828a7d1a2f59f4b36989a49f3')
  ) AS v(signature,expected) LOOP
    SELECT pg_get_functiondef(p.oid) INTO old_ddl FROM pg_proc p
    WHERE p.oid=to_regprocedure(spec.signature) AND p.prosecdef AND p.pronargs=0
      AND pg_get_userbyid(p.proowner)='postgres'
      AND has_function_privilege('authenticated',p.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',p.oid,'EXECUTE');
    IF md5(old_ddl) IS DISTINCT FROM spec.expected THEN RAISE EXCEPTION 'export source or ACL drift'; END IF;
    position_at := strpos(old_ddl,needle);
    IF position_at=0 THEN RAISE EXCEPTION 'export admission boundary drift'; END IF;
    -- Add exactly one closure-aware admission check after the existing Auth
    -- user/session locks and before the first private projection. The closure
    -- path locks the same Auth user for update; no new broad grant is needed.
    EXECUTE overlay(old_ddl placing admission from position_at for 0);
  END LOOP;
END;
$guard$;
