-- PREPARED ONLY. Never run against a hosted project without explicit approval.
-- Caller must independently verify Supabase project axlfbhiedcrefyffmfvs.
-- The transaction defaults to ROLLBACK. A later approved apply changes only its
-- final statement to COMMIT after setting the three review-context values.
-- This file never deletes Auth users, profiles, factors, tokens or secrets.
BEGIN;
SET LOCAL solapath.a14_cleanup_project='axlfbhiedcrefyffmfvs';
SET LOCAL solapath.a14_cleanup_approval='A14-RUN16-APP-FIXTURES-ONLY';
SET LOCAL solapath.a14_cleanup_reviewed_at='2026-12-12T02:51:03.513645+00:00';
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
SET LOCAL search_path=pg_catalog;

DO $review_context$
DECLARE reviewed_at timestamptz;
BEGIN
 BEGIN
  reviewed_at:=nullif(current_setting('solapath.a14_cleanup_reviewed_at',true),'')::timestamptz;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'a14_cleanup_review_context_required';
 END;
 IF current_setting('solapath.a14_cleanup_project',true) IS DISTINCT FROM 'axlfbhiedcrefyffmfvs'
  OR current_setting('solapath.a14_cleanup_approval',true) IS DISTINCT FROM 'A14-RUN16-APP-FIXTURES-ONLY'
  OR reviewed_at IS NULL OR reviewed_at>statement_timestamp()+interval '1 minute'
  OR reviewed_at<statement_timestamp()-interval '15 minutes'
 THEN RAISE EXCEPTION 'a14_cleanup_review_context_required'; END IF;
END $review_context$;

-- Bound concurrent changes while checking and removing the seven exact rows.
LOCK TABLE auth.users,auth.sessions,auth.refresh_tokens,auth.mfa_factors,
 public.profiles,public.family_profiles,public.family_account_memberships,
 public.family_invitations,public.family_members,public.family_walks,
 private.app_admins,billing_candidate.adult_review_requests,
 billing_candidate.adult_review_audit,billing_candidate.family_adult_eligibility,
 billing_candidate.family_seats,billing_candidate.daily_usage,
 billing_candidate.purchase_binding_config,billing_candidate.feature_enforcement_config,
 billing_candidate.grace_config,storage.objects IN SHARE ROW EXCLUSIVE MODE;

DO $cleanup_a14$
DECLARE applicant uuid; reviewer uuid; accounts uuid[]; members uuid[]; families uuid[];
 removed bigint; before_controls boolean[];
BEGIN
 IF (SELECT count(*) FROM auth.users)<>2 THEN
  RAISE EXCEPTION 'a14_cleanup_fixture_identity_changed'; END IF;
 SELECT id INTO applicant FROM auth.users
  WHERE email='solapath-qualification-v2-a14-applicant-dec11@example.invalid'
  AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL
  AND (banned_until IS NULL OR banned_until<=statement_timestamp());
 SELECT id INTO reviewer FROM auth.users
  WHERE email='solapath-qualification-v2-a14-reviewer-dec11@example.invalid'
  AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL
  AND (banned_until IS NULL OR banned_until<=statement_timestamp());
 IF applicant IS NULL OR reviewer IS NULL OR applicant=reviewer THEN
  RAISE EXCEPTION 'a14_cleanup_fixture_identity_changed'; END IF;
 accounts:=ARRAY[applicant,reviewer];
 IF (SELECT count(*) FROM auth.sessions)<>0
  OR (SELECT count(*) FROM auth.refresh_tokens WHERE revoked IS DISTINCT FROM TRUE)<>0
  OR (SELECT count(*) FROM auth.mfa_factors)<>2
  OR EXISTS(SELECT 1 FROM auth.mfa_factors WHERE user_id<>ALL(accounts)
    OR factor_type IS DISTINCT FROM 'totp' OR status IS DISTINCT FROM 'verified')
  OR (SELECT count(*) FROM auth.mfa_factors WHERE user_id=applicant)<>1
  OR (SELECT count(*) FROM auth.mfa_factors WHERE user_id=reviewer)<>1
 THEN RAISE EXCEPTION 'a14_cleanup_auth_state_changed'; END IF;
 before_controls:=ARRAY[public.billing_release_enabled(),
  (SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton),
  (SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton),
  (SELECT enabled FROM billing_candidate.grace_config WHERE singleton)];
 IF before_controls IS DISTINCT FROM ARRAY[FALSE,FALSE,FALSE,FALSE] THEN
  RAISE EXCEPTION 'a14_cleanup_controls_not_disabled'; END IF;
 IF (SELECT count(*) FROM public.profiles)<>2
  OR (SELECT count(*) FROM public.profiles WHERE
    (id=applicant AND display_name='A14 disposable applicant'
     OR id=reviewer AND display_name='A14 disposable reviewer')
    AND memory_enabled=FALSE AND ai_processing_consent=FALSE)<>2
  OR (SELECT count(*) FROM public.family_profiles)<>2
  OR (SELECT count(*) FROM public.family_profiles WHERE
    (profile_id=applicant AND family_name='A14 applicant fixture'
     OR profile_id=reviewer AND family_name='A14 reviewer self-review fixture')
    AND memory_enabled=FALSE AND current_study IS NULL)<>2
  OR (SELECT count(*) FROM public.family_account_memberships)<>2
  OR (SELECT count(*) FROM public.family_account_memberships m
    JOIN public.family_profiles h ON h.id=m.family_profile_id
    WHERE m.profile_id=ANY(accounts) AND h.profile_id=m.profile_id
      AND m.role='OWNER' AND m.invited_by_profile_id IS NULL)<>2
  OR (SELECT count(*) FROM private.app_admins)<>1
  OR (SELECT count(*) FROM private.app_admins
    WHERE profile_id=reviewer AND active AND role='APP_OWNER')<>1
 THEN RAISE EXCEPTION 'a14_cleanup_application_fixture_changed'; END IF;
 SELECT array_agg(id ORDER BY id) INTO members FROM public.family_account_memberships WHERE profile_id=ANY(accounts);
 SELECT array_agg(id ORDER BY id) INTO families FROM public.family_profiles WHERE profile_id=ANY(accounts);
 IF (SELECT count(*) FROM billing_candidate.adult_review_requests)<>2
  OR (SELECT count(*) FROM billing_candidate.adult_review_requests r
    JOIN public.family_account_memberships m ON m.id=r.membership_id
    WHERE r.membership_id=ANY(members) AND r.account_id=m.profile_id
     AND r.state='pending' AND r.reviewer_id IS NULL AND r.reviewed_at IS NULL)<>2
 THEN RAISE EXCEPTION 'a14_cleanup_review_state_changed'; END IF;

 -- No cascade may erase content or evidence beyond the seven reviewed rows.
 IF EXISTS(SELECT 1 FROM public.family_members)
  OR EXISTS(SELECT 1 FROM public.family_walks)
  OR EXISTS(SELECT 1 FROM public.family_invitations)
  OR EXISTS(SELECT 1 FROM billing_candidate.adult_review_audit)
  OR EXISTS(SELECT 1 FROM billing_candidate.family_adult_eligibility)
  OR EXISTS(SELECT 1 FROM billing_candidate.family_seats)
  OR EXISTS(SELECT 1 FROM billing_candidate.daily_usage)
  OR EXISTS(SELECT 1 FROM storage.objects)
 THEN RAISE EXCEPTION 'a14_cleanup_unexpected_dependent_data'; END IF;
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN
   ('public.profiles'::regclass,'public.family_profiles'::regclass,
    'public.family_account_memberships'::regclass,'private.app_admins'::regclass,
    'billing_candidate.adult_review_requests'::regclass))
  OR EXISTS(SELECT 1 FROM pg_rewrite WHERE rulename<>'_RETURN' AND ev_class IN
   ('public.profiles'::regclass,'public.family_profiles'::regclass,
    'public.family_account_memberships'::regclass,'private.app_admins'::regclass,
    'billing_candidate.adult_review_requests'::regclass))
 THEN RAISE EXCEPTION 'a14_cleanup_unexpected_trigger_or_rule'; END IF;
 IF EXISTS(
  WITH expected(child,name,parent,definition) AS (VALUES
   ('billing_candidate.adult_review_audit'::regclass,'adult_review_audit_account_id_fkey','public.profiles'::regclass,'FOREIGN KEY (account_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('billing_candidate.adult_review_audit'::regclass,'adult_review_audit_membership_id_fkey','public.family_account_memberships'::regclass,'FOREIGN KEY (membership_id) REFERENCES public.family_account_memberships(id) ON DELETE CASCADE'),
   ('billing_candidate.adult_review_audit'::regclass,'adult_review_audit_reviewer_id_fkey','public.profiles'::regclass,'FOREIGN KEY (reviewer_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
   ('billing_candidate.adult_review_requests'::regclass,'adult_review_requests_account_id_fkey','public.profiles'::regclass,'FOREIGN KEY (account_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('billing_candidate.adult_review_requests'::regclass,'adult_review_requests_membership_id_fkey','public.family_account_memberships'::regclass,'FOREIGN KEY (membership_id) REFERENCES public.family_account_memberships(id) ON DELETE CASCADE'),
   ('billing_candidate.adult_review_requests'::regclass,'adult_review_requests_reviewer_id_fkey','public.profiles'::regclass,'FOREIGN KEY (reviewer_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
   ('billing_candidate.daily_usage'::regclass,'daily_usage_account_id_fkey','auth.users'::regclass,'FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE CASCADE'),
   ('billing_candidate.family_adult_eligibility'::regclass,'family_adult_eligibility_account_id_fkey','public.profiles'::regclass,'FOREIGN KEY (account_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('billing_candidate.family_adult_eligibility'::regclass,'family_adult_eligibility_membership_id_fkey','public.family_account_memberships'::regclass,'FOREIGN KEY (membership_id) REFERENCES public.family_account_memberships(id) ON DELETE CASCADE'),
   ('billing_candidate.family_seats'::regclass,'family_seats_purchaser_id_fkey','public.profiles'::regclass,'FOREIGN KEY (purchaser_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('billing_candidate.family_seats'::regclass,'family_seats_recipient_id_fkey','public.profiles'::regclass,'FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('public.family_account_memberships'::regclass,'family_account_memberships_family_profile_id_fkey','public.family_profiles'::regclass,'FOREIGN KEY (family_profile_id) REFERENCES public.family_profiles(id) ON DELETE CASCADE'),
   ('public.family_account_memberships'::regclass,'family_account_memberships_invited_by_profile_id_fkey','public.profiles'::regclass,'FOREIGN KEY (invited_by_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
   ('public.family_account_memberships'::regclass,'family_account_memberships_profile_id_fkey','public.profiles'::regclass,'FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('public.family_invitations'::regclass,'family_invitations_accepted_by_profile_id_fkey','public.profiles'::regclass,'FOREIGN KEY (accepted_by_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
   ('public.family_invitations'::regclass,'family_invitations_created_by_profile_id_fkey','public.profiles'::regclass,'FOREIGN KEY (created_by_profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL'),
   ('public.family_invitations'::regclass,'family_invitations_family_profile_id_fkey','public.family_profiles'::regclass,'FOREIGN KEY (family_profile_id) REFERENCES public.family_profiles(id) ON DELETE CASCADE'),
   ('public.family_members'::regclass,'family_members_family_profile_id_fkey','public.family_profiles'::regclass,'FOREIGN KEY (family_profile_id) REFERENCES public.family_profiles(id) ON DELETE CASCADE'),
   ('public.family_profiles'::regclass,'family_profiles_profile_id_fkey','public.profiles'::regclass,'FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE RESTRICT'),
   ('public.family_walks'::regclass,'family_walks_family_profile_id_fkey','public.family_profiles'::regclass,'FOREIGN KEY (family_profile_id) REFERENCES public.family_profiles(id) ON DELETE CASCADE'),
   ('private.app_admins'::regclass,'app_admins_profile_id_fkey','public.profiles'::regclass,'FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE'),
   ('public.profiles'::regclass,'profiles_id_auth_users_fkey','auth.users'::regclass,'FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE')
  ), actual AS (
   SELECT c.conrelid,c.conname::text,c.confrelid,pg_get_constraintdef(c.oid)
   FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
   WHERE c.contype='f' AND (c.confrelid IN
    ('public.profiles'::regclass,'public.family_profiles'::regclass,
     'public.family_account_memberships'::regclass,'private.app_admins'::regclass,
     'billing_candidate.adult_review_requests'::regclass)
    OR c.confrelid='auth.users'::regclass AND n.nspname<>'auth')
  )
  (SELECT * FROM expected EXCEPT SELECT * FROM actual)
  UNION ALL (SELECT * FROM actual EXCEPT SELECT * FROM expected)
 ) THEN RAISE EXCEPTION 'a14_cleanup_foreign_key_contract_changed'; END IF;

 DELETE FROM billing_candidate.adult_review_requests
 WHERE membership_id=ANY(members) AND account_id=ANY(accounts)
  AND state='pending' AND reviewer_id IS NULL AND reviewed_at IS NULL;
 GET DIAGNOSTICS removed=ROW_COUNT;
 IF removed<>2 THEN RAISE EXCEPTION 'a14_cleanup_row_count_mismatch'; END IF;
 DELETE FROM private.app_admins WHERE profile_id=reviewer AND role='APP_OWNER' AND active;
 GET DIAGNOSTICS removed=ROW_COUNT;
 IF removed<>1 THEN RAISE EXCEPTION 'a14_cleanup_row_count_mismatch'; END IF;
 DELETE FROM public.family_account_memberships WHERE id=ANY(members) AND profile_id=ANY(accounts) AND role='OWNER';
 GET DIAGNOSTICS removed=ROW_COUNT;
 IF removed<>2 THEN RAISE EXCEPTION 'a14_cleanup_row_count_mismatch'; END IF;
 DELETE FROM public.family_profiles WHERE id=ANY(families) AND profile_id=ANY(accounts) AND memory_enabled=FALSE;
 GET DIAGNOSTICS removed=ROW_COUNT;
 IF removed<>2 THEN RAISE EXCEPTION 'a14_cleanup_row_count_mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM billing_candidate.adult_review_requests)
  OR EXISTS(SELECT 1 FROM private.app_admins)
  OR EXISTS(SELECT 1 FROM public.family_account_memberships)
  OR EXISTS(SELECT 1 FROM public.family_profiles)
  OR (SELECT count(*) FROM auth.users)<>2 OR (SELECT count(*) FROM public.profiles)<>2
  OR (SELECT count(*) FROM auth.mfa_factors)<>2 OR EXISTS(SELECT 1 FROM auth.sessions)
  OR EXISTS(SELECT 1 FROM auth.refresh_tokens WHERE revoked IS DISTINCT FROM TRUE)
  OR before_controls IS DISTINCT FROM ARRAY[public.billing_release_enabled(),
   (SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton),
   (SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton),
   (SELECT enabled FROM billing_candidate.grace_config WHERE singleton)]
 THEN RAISE EXCEPTION 'a14_cleanup_postcondition_failed'; END IF;
END $cleanup_a14$;

SELECT jsonb_build_object('scope','a14_application_fixture_cleanup_result',
 'auth_users',(SELECT count(*) FROM auth.users),'profiles',(SELECT count(*) FROM public.profiles),
 'mfa_factors',(SELECT count(*) FROM auth.mfa_factors),'sessions',(SELECT count(*) FROM auth.sessions),
 'households',(SELECT count(*) FROM public.family_profiles),
 'memberships',(SELECT count(*) FROM public.family_account_memberships),
 'registry_rows',(SELECT count(*) FROM private.app_admins),
 'review_requests',(SELECT count(*) FROM billing_candidate.adult_review_requests),
 'accounts_deleted',FALSE,'credentials_deleted',FALSE) AS result;
COMMIT;
