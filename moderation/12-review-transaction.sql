-- Nested transactions can use a different tuple xmin than the top-level transaction.
-- Store a top-level xid8 for new operator actions, without attributing earlier events.
BEGIN;
ALTER TABLE private.safety_events ADD COLUMN action_xid xid8;
ALTER TABLE private.safety_events ALTER COLUMN action_xid SET DEFAULT pg_current_xact_id();
CREATE OR REPLACE FUNCTION private.community_content_guard()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  n jsonb := pg_catalog.to_jsonb(NEW);
  o jsonb;
  v_mode text := TG_ARGV[0];
  v_fields text[] := pg_catalog.string_to_array(TG_ARGV[1],',');
  v_family uuid; v_target uuid; v_assignment jsonb; v_field text; v_changed boolean := false;
BEGIN
  IF TG_OP='UPDATE' THEN o:=pg_catalog.to_jsonb(OLD); END IF;
  IF v_mode='circle_visibility' AND n->>'visibility'='private' THEN RETURN NEW; END IF;
  IF v_mode='church_sermon' AND n->>'church_id' IS NULL THEN RETURN NEW; END IF;
  IF v_mode='opt_in' AND (n->>'opt_in' IS DISTINCT FROM 'true' OR n->>'partner_profile_id' IS NULL) THEN RETURN NEW; END IF;
  -- Exact neutralization only. A report and operator event for this row and transaction are required.
  IF TG_OP='UPDATE' AND (
     (TG_TABLE_NAME='family_members' AND n->>'nickname' IS NULL AND n-'nickname'-'updated_at'=o-'nickname'-'updated_at') OR
     (TG_TABLE_NAME='family_profiles' AND n->>'family_name'='Family' AND n-'family_name'-'updated_at'=o-'family_name'-'updated_at')
  ) AND EXISTS(
    SELECT 1 FROM private.safety_events e JOIN public.community_abuse_reports r ON e.report_id=r.id
    WHERE e.action IN ('removed','removed_restricted') AND e.operator_id=auth.uid() AND e.action_xid=pg_current_xact_id()
     AND r.item_kind=TG_TABLE_NAME AND r.item_key=OLD.id AND r.post_version=OLD.xmin::text AND r.status='reviewed'
  ) THEN RETURN NEW; END IF;
  IF v_mode IN ('family_profile','family_content','family_prayer_update') THEN
    IF v_mode='family_profile' AND TG_OP='INSERT' THEN
      -- A new owner's private Family is not a cross-user publication.
      IF auth.role() IS DISTINCT FROM 'service_role' AND (auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM (n->>'profile_id')::uuid) THEN
        RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END IF;
    IF v_mode='family_profile' THEN v_family:=(n->>'id')::uuid;
    ELSIF v_mode='family_content' THEN v_family:=(n->>'family_profile_id')::uuid;
    ELSE
      SELECT p.family_profile_id INTO v_family FROM public.family_prayers AS p
        WHERE p.id=(n->>'family_prayer_id')::uuid;
    END IF;
    -- BEFORE triggers run before WITH CHECK; never expose a private household's
    -- existence, membership count or content to an unauthorized direct caller.
    IF v_family IS NULL OR (auth.role() IS DISTINCT FROM 'service_role' AND
      NOT EXISTS (SELECT 1 FROM public.family_account_memberships m
        WHERE m.family_profile_id=v_family AND m.profile_id=auth.uid())) THEN
      RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
    END IF;
    IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'moderation_transaction_requires_read_committed' USING ERRCODE='25000';
    END IF;
    -- Same family advisory-lock domain as historical accept_family_invitation.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_family::text,1));
    IF auth.role() IS DISTINCT FROM 'service_role' AND
      NOT EXISTS (SELECT 1 FROM public.family_account_memberships m
        WHERE m.family_profile_id=v_family AND m.profile_id=auth.uid()) THEN
      RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
    END IF;
    IF (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=v_family)<2 THEN RETURN NEW; END IF;
  END IF;
  IF v_mode='display_only' THEN
    IF TG_OP='INSERT' OR n->'display_name' IS DISTINCT FROM o->'display_name' THEN
      PERFORM private.check_community_fields(n,v_fields);
    END IF;
    RETURN NEW;
  END IF;
  IF v_mode='church_study' AND TG_OP='UPDATE' AND o->>'status'='published'
    AND n->>'status' IN ('draft','archived')
    AND n->'title' IS NOT DISTINCT FROM o->'title'
    AND n->'description' IS NOT DISTINCT FROM o->'description' THEN
    RETURN NEW; -- unpublishing a study remains available under a restriction
  END IF;
  IF TG_TABLE_NAME='encouragements' THEN v_target:=(n->>'to_profile_id')::uuid;
  ELSIF v_mode='opt_in' THEN v_target:=(n->>'partner_profile_id')::uuid;
  END IF;
  PERFORM private.assert_community_contributor(v_target);
  -- Existing historical content is not scanned on status-only updates except when
  -- a row is made newly visible. Scope changes must recheck the full projection.
  IF TG_OP='INSERT' THEN v_changed:=true;
  ELSE
    FOREACH v_field IN ARRAY v_fields LOOP
      IF n->v_field IS DISTINCT FROM o->v_field THEN v_changed:=true; END IF;
    END LOOP;
    IF v_mode='circle_visibility' AND (n->'visibility' IS DISTINCT FROM o->'visibility' OR n->'circle_id' IS DISTINCT FROM o->'circle_id') THEN v_changed:=true; END IF;
    IF v_mode='church_sermon' AND n->'church_id' IS DISTINCT FROM o->'church_id' THEN v_changed:=true; END IF;
    IF v_mode='opt_in' AND (n->'opt_in' IS DISTINCT FROM o->'opt_in' OR n->'partner_profile_id' IS DISTINCT FROM o->'partner_profile_id' OR n->'circle_id' IS DISTINCT FROM o->'circle_id') THEN v_changed:=true; END IF;
    IF v_mode='family_content' AND n->'family_profile_id' IS DISTINCT FROM o->'family_profile_id' THEN v_changed:=true; END IF;
    IF v_mode='family_prayer_update' AND n->'family_prayer_id' IS DISTINCT FROM o->'family_prayer_id' THEN v_changed:=true; END IF;
    -- Guard all changes of parent/audience scope, including direct API edits.
    IF n->'circle_id' IS DISTINCT FROM o->'circle_id' OR n->'church_id' IS DISTINCT FROM o->'church_id'
       OR n->'group_id' IS DISTINCT FROM o->'group_id' OR n->'church_study_id' IS DISTINCT FROM o->'church_study_id'
       OR n->'to_profile_id' IS DISTINCT FROM o->'to_profile_id' THEN v_changed:=true; END IF;
  END IF;
  IF v_mode='church_study' AND n->>'status'='published' AND (TG_OP='INSERT' OR o->>'status' IS DISTINCT FROM 'published') THEN
    IF auth.role() IS DISTINCT FROM 'service_role' AND
      public.is_verified_church_publisher((n->>'church_id')::uuid) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
    END IF;
    v_changed:=true;
    FOR v_assignment IN SELECT pg_catalog.to_jsonb(a) FROM public.church_study_assignments a WHERE a.church_study_id=(n->>'id')::uuid LOOP
      PERFORM private.check_community_fields(v_assignment,ARRAY['week_label','passage_reference','reading_objective','discussion_questions','prayer_focus']);
    END LOOP;
  END IF;
  IF v_changed THEN PERFORM private.check_community_fields(n,v_fields); END IF;
  RETURN NEW;
END;
$fn$;
COMMIT;
