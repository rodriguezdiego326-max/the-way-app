begin; set local statement_timeout='10s'; set local lock_timeout='2s';
create schema solapath_qual_circle_session;
revoke all on schema solapath_qual_circle_session from public,anon,authenticated,service_role;
create table solapath_qual_circle_session.test_users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
create table solapath_qual_circle_session.test_sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create table solapath_qual_circle_session.profiles(id uuid primary key);
create table solapath_qual_circle_session.circles(id uuid primary key,owner_profile_id uuid,name text,circle_type text,description text);
create table solapath_qual_circle_session.circle_members(id bigint generated always as identity,circle_id uuid,profile_id uuid,role text,unique(circle_id,profile_id));
create table solapath_qual_circle_session.circle_invitations(id uuid primary key,circle_id uuid,invited_by_profile_id uuid,invite_code text unique,expires_at timestamptz,revoked_at timestamptz,accepted_at timestamptz,accepted_by_profile_id uuid);
create function solapath_qual_circle_session.test_uid() returns uuid language sql stable set search_path='' as $$select nullif(current_setting('solapath_test.uid',true),'')::uuid$$;
create function solapath_qual_circle_session.test_jwt() returns jsonb language sql stable set search_path='' as $$select jsonb_build_object('session_id',nullif(current_setting('solapath_test.sid',true),''))$$;
create function solapath_qual_circle_session.uid(n integer) returns uuid language sql immutable as $$select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE OR REPLACE FUNCTION solapath_qual_circle_session.preview_circle_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT solapath_qual_circle_session.test_uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv solapath_qual_circle_session.circle_invitations;
  v_circle solapath_qual_circle_session.circles;
  v_count integer;
  v_session_text text := solapath_qual_circle_session.test_jwt()->>'session_id';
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
  SELECT s.not_after INTO v_deadline FROM solapath_qual_circle_session.test_sessions s
    WHERE s.id=v_session AND s.user_id=v_uid;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM solapath_qual_circle_session.profiles p JOIN solapath_qual_circle_session.test_users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM solapath_qual_circle_session.circle_invitations WHERE invite_code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM solapath_qual_circle_session.circles WHERE id = v_inv.circle_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM solapath_qual_circle_session.circle_members m
    JOIN solapath_qual_circle_session.profiles p ON p.id=m.profile_id
    JOIN solapath_qual_circle_session.test_users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM solapath_qual_circle_session.circle_members cm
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

  SELECT count(*)::integer INTO v_count FROM solapath_qual_circle_session.circle_members cm WHERE cm.circle_id = v_circle.id;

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
CREATE OR REPLACE FUNCTION solapath_qual_circle_session.accept_circle_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT solapath_qual_circle_session.test_uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv solapath_qual_circle_session.circle_invitations;
  v_circle solapath_qual_circle_session.circles;
  v_count integer;
  v_session_text text := solapath_qual_circle_session.test_jwt()->>'session_id';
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
  PERFORM 1 FROM solapath_qual_circle_session.test_users u
    WHERE u.id=v_uid OR u.id IN (SELECT i.invited_by_profile_id FROM solapath_qual_circle_session.circle_invitations i WHERE i.invite_code=v_code)
    ORDER BY u.id FOR SHARE;
  SELECT s.not_after INTO v_deadline FROM solapath_qual_circle_session.test_sessions s
    WHERE s.id=v_session AND s.user_id=v_uid FOR SHARE;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM solapath_qual_circle_session.profiles p JOIN solapath_qual_circle_session.test_users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR KEY SHARE OF p
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM solapath_qual_circle_session.circle_invitations WHERE invite_code = v_code FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM solapath_qual_circle_session.circles WHERE id = v_inv.circle_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM solapath_qual_circle_session.circle_members m
    JOIN solapath_qual_circle_session.profiles p ON p.id=m.profile_id
    JOIN solapath_qual_circle_session.test_users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR SHARE OF m,p,u
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM solapath_qual_circle_session.circle_members cm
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

  SELECT count(*)::integer INTO v_count FROM solapath_qual_circle_session.circle_members cm WHERE cm.circle_id = v_circle.id;
  IF v_count >= 12 THEN
    RETURN jsonb_build_object('status', 'full');
  END IF;

  IF v_deadline IS NOT NULL AND v_deadline<=clock_timestamp() THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  INSERT INTO solapath_qual_circle_session.circle_members (circle_id, profile_id, role)
  VALUES (v_circle.id, v_uid, 'MEMBER');

  UPDATE solapath_qual_circle_session.circle_invitations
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
alter table solapath_qual_circle_session.test_users enable row level security;
revoke all on solapath_qual_circle_session.test_users from public,anon,authenticated,service_role;
alter table solapath_qual_circle_session.test_sessions enable row level security;
revoke all on solapath_qual_circle_session.test_sessions from public,anon,authenticated,service_role;
alter table solapath_qual_circle_session.profiles enable row level security;
revoke all on solapath_qual_circle_session.profiles from public,anon,authenticated,service_role;
alter table solapath_qual_circle_session.circles enable row level security;
revoke all on solapath_qual_circle_session.circles from public,anon,authenticated,service_role;
alter table solapath_qual_circle_session.circle_members enable row level security;
revoke all on solapath_qual_circle_session.circle_members from public,anon,authenticated,service_role;
alter table solapath_qual_circle_session.circle_invitations enable row level security;
revoke all on solapath_qual_circle_session.circle_invitations from public,anon,authenticated,service_role;
revoke all on function solapath_qual_circle_session.test_uid() from public,anon,authenticated,service_role;
revoke all on function solapath_qual_circle_session.test_jwt() from public,anon,authenticated,service_role;
revoke all on function solapath_qual_circle_session.uid(integer) from public,anon,authenticated,service_role;
revoke all on function solapath_qual_circle_session.preview_circle_invitation(text) from public,anon,authenticated,service_role;
revoke all on function solapath_qual_circle_session.accept_circle_invitation(text) from public,anon,authenticated,service_role;
do $seed$
declare k int; n int; 
begin
 for k in 1..8 loop
 n:=k*1000;
 insert into solapath_qual_circle_session.test_users(id) select solapath_qual_circle_session.uid(n+v) from unnest(array[1,2,3,4]) v;
 insert into solapath_qual_circle_session.profiles(id) select solapath_qual_circle_session.uid(n+v) from unnest(array[1,2,3,4]) v;
 insert into solapath_qual_circle_session.test_sessions(id,user_id) select solapath_qual_circle_session.uid(n+100+v),solapath_qual_circle_session.uid(n+v) from unnest(array[1,2,3,4]) v;
 insert into solapath_qual_circle_session.circles(id,owner_profile_id,name,circle_type,description)
 values(solapath_qual_circle_session.uid(n+200),solapath_qual_circle_session.uid(n+1),'Synthetic Circle','study','Synthetic only');
 insert into solapath_qual_circle_session.circle_members(circle_id,profile_id,role) values(solapath_qual_circle_session.uid(n+200),solapath_qual_circle_session.uid(n+1),'OWNER'),(solapath_qual_circle_session.uid(n+200),solapath_qual_circle_session.uid(n+2),'MEMBER');
 insert into solapath_qual_circle_session.circle_invitations(id,circle_id,invited_by_profile_id,invite_code)
 values(solapath_qual_circle_session.uid(n+300),solapath_qual_circle_session.uid(n+200),solapath_qual_circle_session.uid(n+1),lpad(k::text,24,'0'));
 end loop;
end
$seed$;
select count(*) cases from solapath_qual_circle_session.circle_invitations;
commit;
