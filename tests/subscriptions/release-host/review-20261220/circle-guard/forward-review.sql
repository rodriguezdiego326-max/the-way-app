-- REVIEW ONLY: rollback by default. Never change COMMIT behavior without separate deployment review.
begin;
set local lock_timeout='3s';
set local statement_timeout='15s';
do $preflight$
begin
 if not exists(select 1 from pg_catalog.pg_proc p
  where p.oid='public.preview_circle_invitation(text)'::regprocedure
    and p.prosrc=$live$
DECLARE
v_uid uuid := (SELECT auth.uid());
v_code text := lower(btrim(coalesce(p_code, '')));
v_inv public.circle_invitations;
v_circle public.circles;
v_count integer;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
END IF;
IF v_code !~ '^[0-9a-f]{24}$' THEN
RETURN jsonb_build_object('status', 'invalid');
END IF;

SELECT * INTO v_inv FROM public.circle_invitations WHERE invite_code = v_code;
IF NOT FOUND THEN
RETURN jsonb_build_object('status', 'invalid');
END IF;

SELECT * INTO v_circle FROM public.circles WHERE id = v_inv.circle_id;
IF NOT FOUND THEN
RETURN jsonb_build_object('status', 'invalid');
END IF;

IF EXISTS (
SELECT 1 FROM public.circle_members cm
WHERE cm.circle_id = v_circle.id AND cm.profile_id = v_uid
) THEN
RETURN jsonb_build_object('status', 'already_member', 'circle_id', v_circle.id, 'circle_name', v_circle.name);
END IF;

IF v_inv.revoked_at IS NOT NULL THEN
RETURN jsonb_build_object('status', 'revoked');
END IF;
IF v_inv.accepted_at IS NOT NULL THEN
RETURN jsonb_build_object('status', 'used');
END IF;
IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
RETURN jsonb_build_object('status', 'expired');
END IF;

SELECT count(*)::integer INTO v_count FROM public.circle_members cm WHERE cm.circle_id = v_circle.id;

IF v_count >= 12 THEN
RETURN jsonb_build_object('status', 'full', 'circle_name', v_circle.name);
END IF;

RETURN jsonb_build_object(
'status', 'valid',
'circle_name', v_circle.name,
'circle_type', v_circle.circle_type,
'description', v_circle.description,
'member_count', v_count,
'max_members', 12,
'expires_at', v_inv.expires_at
);
END;
$live$
    and length(p.prosrc)=1646 and md5(p.prosrc)='cd25f261997a401ae0dd5b1f1e19f471'
    and p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
    and (select array_agg((case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end)||':'||a.privilege_type||':'||a.is_grantable::text order by case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end,a.privilege_type)
       from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a)
      =array['authenticated:EXECUTE:false','postgres:EXECUTE:false','service_role:EXECUTE:false'])
 then raise exception 'original preview_circle_invitation definition or grants changed'; end if;
 if not exists(select 1 from pg_catalog.pg_proc p
  where p.oid='public.accept_circle_invitation(text)'::regprocedure
    and p.prosrc=$live$
DECLARE
v_uid uuid := (SELECT auth.uid());
v_code text := lower(btrim(coalesce(p_code, '')));
v_inv public.circle_invitations;
v_circle public.circles;
v_count integer;
BEGIN
IF v_uid IS NULL THEN
RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
END IF;
IF v_code !~ '^[0-9a-f]{24}$' THEN
RETURN jsonb_build_object('status', 'invalid');
END IF;

SELECT * INTO v_inv FROM public.circle_invitations WHERE invite_code = v_code FOR UPDATE;
IF NOT FOUND THEN
RETURN jsonb_build_object('status', 'invalid');
END IF;

SELECT * INTO v_circle FROM public.circles WHERE id = v_inv.circle_id FOR UPDATE;
IF NOT FOUND THEN
RETURN jsonb_build_object('status', 'invalid');
END IF;

IF EXISTS (
SELECT 1 FROM public.circle_members cm
WHERE cm.circle_id = v_circle.id AND cm.profile_id = v_uid
) THEN
RETURN jsonb_build_object('status', 'already_member', 'circle_id', v_circle.id, 'circle_name', v_circle.name);
END IF;

IF v_inv.revoked_at IS NOT NULL THEN
RETURN jsonb_build_object('status', 'revoked');
END IF;
IF v_inv.accepted_at IS NOT NULL THEN
RETURN jsonb_build_object('status', 'used');
END IF;
IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
RETURN jsonb_build_object('status', 'expired');
END IF;

SELECT count(*)::integer INTO v_count FROM public.circle_members cm WHERE cm.circle_id = v_circle.id;
IF v_count >= 12 THEN
RETURN jsonb_build_object('status', 'full');
END IF;

INSERT INTO public.circle_members (circle_id, profile_id, role)
VALUES (v_circle.id, v_uid, 'MEMBER');

UPDATE public.circle_invitations
SET accepted_at = now(), accepted_by_profile_id = v_uid
WHERE id = v_inv.id;

RETURN jsonb_build_object(
'status', 'joined',
'circle_id', v_circle.id,
'circle_name', v_circle.name,
'circle_type', v_circle.circle_type
);
END;
$live$
    and length(p.prosrc)=1766 and md5(p.prosrc)='bd4a9faee27894bca7a788ed02e74f61'
    and p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
    and (select array_agg((case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end)||':'||a.privilege_type||':'||a.is_grantable::text order by case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end,a.privilege_type)
       from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a)
      =array['authenticated:EXECUTE:false','postgres:EXECUTE:false','service_role:EXECUTE:false'])
 then raise exception 'original accept_circle_invitation definition or grants changed'; end if;
end $preflight$;

CREATE OR REPLACE FUNCTION public.preview_circle_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv public.circle_invitations;
  v_circle public.circles;
  v_count integer;
  v_session_text text := auth.jwt()->>'session_id';
  v_session uuid;
  v_deadline timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF v_code !~ '^[0-9a-f]{24}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- A syntactically valid JWT alone is not proof of an active session.
  IF v_session_text IS NULL OR v_session_text !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_session := v_session_text::uuid;
  SELECT s.not_after INTO v_deadline FROM auth.sessions s
    WHERE s.id=v_session AND s.user_id=v_uid;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM public.circle_invitations WHERE invite_code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM public.circles WHERE id = v_inv.circle_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM public.circle_members m
    JOIN public.profiles p ON p.id=m.profile_id
    JOIN auth.users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.circle_members cm
    WHERE cm.circle_id = v_circle.id AND cm.profile_id = v_uid
  ) THEN
    RETURN jsonb_build_object('status', 'already_member', 'circle_id', v_circle.id, 'circle_name', v_circle.name);
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'revoked');
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;
  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  SELECT count(*)::integer INTO v_count FROM public.circle_members cm WHERE cm.circle_id = v_circle.id;

  IF v_count >= 12 THEN
    RETURN jsonb_build_object('status', 'full', 'circle_name', v_circle.name);
  END IF;

  RETURN jsonb_build_object(
    'status', 'valid',
    'circle_name', v_circle.name,
    'circle_type', v_circle.circle_type,
    'description', v_circle.description,
    'member_count', v_count,
    'max_members', 12,
    'expires_at', v_inv.expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_circle_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv public.circle_invitations;
  v_circle public.circles;
  v_count integer;
  v_session_text text := auth.jwt()->>'session_id';
  v_session uuid;
  v_deadline timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF v_code !~ '^[0-9a-f]{24}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- A syntactically valid JWT alone is not proof of an active session.
  IF v_session_text IS NULL OR v_session_text !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_session := v_session_text::uuid;
  -- Match account-closure ordering: lock identities before dependent rows.
  PERFORM 1 FROM auth.users u
    WHERE u.id=v_uid OR u.id IN (SELECT i.invited_by_profile_id FROM public.circle_invitations i WHERE i.invite_code=v_code)
    ORDER BY u.id FOR SHARE;
  SELECT s.not_after INTO v_deadline FROM auth.sessions s
    WHERE s.id=v_session AND s.user_id=v_uid FOR SHARE;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR KEY SHARE OF p
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM public.circle_invitations WHERE invite_code = v_code FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM public.circles WHERE id = v_inv.circle_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM public.circle_members m
    JOIN public.profiles p ON p.id=m.profile_id
    JOIN auth.users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR SHARE OF m,p,u
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.circle_members cm
    WHERE cm.circle_id = v_circle.id AND cm.profile_id = v_uid
  ) THEN
    RETURN jsonb_build_object('status', 'already_member', 'circle_id', v_circle.id, 'circle_name', v_circle.name);
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'revoked');
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;
  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  SELECT count(*)::integer INTO v_count FROM public.circle_members cm WHERE cm.circle_id = v_circle.id;
  IF v_count >= 12 THEN
    RETURN jsonb_build_object('status', 'full');
  END IF;

  IF v_deadline IS NOT NULL AND v_deadline<=clock_timestamp() THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  INSERT INTO public.circle_members (circle_id, profile_id, role)
  VALUES (v_circle.id, v_uid, 'MEMBER');

  UPDATE public.circle_invitations
  SET accepted_at = now(), accepted_by_profile_id = v_uid
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'status', 'joined',
    'circle_id', v_circle.id,
    'circle_name', v_circle.name,
    'circle_type', v_circle.circle_type
  );
END;
$$;
-- CREATE OR REPLACE preserves existing ownership and ACL. Recheck exact result.
do $postflight$
begin
 if not exists(select 1 from pg_catalog.pg_proc p
 where p.oid='public.preview_circle_invitation(text)'::regprocedure and p.prosrc=$candidate$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv public.circle_invitations;
  v_circle public.circles;
  v_count integer;
  v_session_text text := auth.jwt()->>'session_id';
  v_session uuid;
  v_deadline timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF v_code !~ '^[0-9a-f]{24}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- A syntactically valid JWT alone is not proof of an active session.
  IF v_session_text IS NULL OR v_session_text !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_session := v_session_text::uuid;
  SELECT s.not_after INTO v_deadline FROM auth.sessions s
    WHERE s.id=v_session AND s.user_id=v_uid;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM public.circle_invitations WHERE invite_code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM public.circles WHERE id = v_inv.circle_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM public.circle_members m
    JOIN public.profiles p ON p.id=m.profile_id
    JOIN auth.users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.circle_members cm
    WHERE cm.circle_id = v_circle.id AND cm.profile_id = v_uid
  ) THEN
    RETURN jsonb_build_object('status', 'already_member', 'circle_id', v_circle.id, 'circle_name', v_circle.name);
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'revoked');
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;
  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  SELECT count(*)::integer INTO v_count FROM public.circle_members cm WHERE cm.circle_id = v_circle.id;

  IF v_count >= 12 THEN
    RETURN jsonb_build_object('status', 'full', 'circle_name', v_circle.name);
  END IF;

  RETURN jsonb_build_object(
    'status', 'valid',
    'circle_name', v_circle.name,
    'circle_type', v_circle.circle_type,
    'description', v_circle.description,
    'member_count', v_count,
    'max_members', 12,
    'expires_at', v_inv.expires_at
  );
END;
$candidate$
 and p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
 and (select array_agg((case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end)||':'||a.privilege_type||':'||a.is_grantable::text order by case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end,a.privilege_type) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a)
 =array['authenticated:EXECUTE:false','postgres:EXECUTE:false','service_role:EXECUTE:false'])
 then raise exception 'candidate preview_circle_invitation body or grants changed'; end if;
 if not exists(select 1 from pg_catalog.pg_proc p
 where p.oid='public.accept_circle_invitation(text)'::regprocedure and p.prosrc=$candidate$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv public.circle_invitations;
  v_circle public.circles;
  v_count integer;
  v_session_text text := auth.jwt()->>'session_id';
  v_session uuid;
  v_deadline timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF v_code !~ '^[0-9a-f]{24}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- A syntactically valid JWT alone is not proof of an active session.
  IF v_session_text IS NULL OR v_session_text !~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  v_session := v_session_text::uuid;
  -- Match account-closure ordering: lock identities before dependent rows.
  PERFORM 1 FROM auth.users u
    WHERE u.id=v_uid OR u.id IN (SELECT i.invited_by_profile_id FROM public.circle_invitations i WHERE i.invite_code=v_code)
    ORDER BY u.id FOR SHARE;
  SELECT s.not_after INTO v_deadline FROM auth.sessions s
    WHERE s.id=v_session AND s.user_id=v_uid FOR SHARE;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR KEY SHARE OF p
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM public.circle_invitations WHERE invite_code = v_code FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM public.circles WHERE id = v_inv.circle_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM public.circle_members m
    JOIN public.profiles p ON p.id=m.profile_id
    JOIN auth.users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR SHARE OF m,p,u
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.circle_members cm
    WHERE cm.circle_id = v_circle.id AND cm.profile_id = v_uid
  ) THEN
    RETURN jsonb_build_object('status', 'already_member', 'circle_id', v_circle.id, 'circle_name', v_circle.name);
  END IF;

  IF v_inv.revoked_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'revoked');
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RETURN jsonb_build_object('status', 'used');
  END IF;
  IF v_inv.expires_at IS NOT NULL AND v_inv.expires_at <= now() THEN
    RETURN jsonb_build_object('status', 'expired');
  END IF;

  SELECT count(*)::integer INTO v_count FROM public.circle_members cm WHERE cm.circle_id = v_circle.id;
  IF v_count >= 12 THEN
    RETURN jsonb_build_object('status', 'full');
  END IF;

  IF v_deadline IS NOT NULL AND v_deadline<=clock_timestamp() THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  INSERT INTO public.circle_members (circle_id, profile_id, role)
  VALUES (v_circle.id, v_uid, 'MEMBER');

  UPDATE public.circle_invitations
  SET accepted_at = now(), accepted_by_profile_id = v_uid
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'status', 'joined',
    'circle_id', v_circle.id,
    'circle_name', v_circle.name,
    'circle_type', v_circle.circle_type
  );
END;
$candidate$
 and p.prosecdef and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
 and (select array_agg((case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end)||':'||a.privilege_type||':'||a.is_grantable::text order by case when a.grantee=0 then 'PUBLIC' else a.grantee::regrole::text end,a.privilege_type) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a)
 =array['authenticated:EXECUTE:false','postgres:EXECUTE:false','service_role:EXECUTE:false'])
 then raise exception 'candidate accept_circle_invitation body or grants changed'; end if;
end $postflight$;

rollback;

