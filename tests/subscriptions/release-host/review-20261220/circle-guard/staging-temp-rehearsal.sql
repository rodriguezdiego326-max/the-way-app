begin; set local statement_timeout='10s'; set local lock_timeout='2s';
create temp table test_users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
create temp table test_sessions(id uuid primary key,user_id uuid,not_after timestamptz);
create temp table profiles(id uuid primary key);
create temp table circles(id uuid primary key,owner_profile_id uuid,name text,circle_type text,description text);
create temp table circle_members(id bigint generated always as identity,circle_id uuid,profile_id uuid,role text,unique(circle_id,profile_id));
create temp table circle_invitations(id uuid primary key,circle_id uuid,invited_by_profile_id uuid,invite_code text unique,expires_at timestamptz,revoked_at timestamptz,accepted_at timestamptz,accepted_by_profile_id uuid);
create function pg_temp.test_uid() returns uuid language sql stable set search_path='' as $$select nullif(current_setting('solapath_test.uid',true),'')::uuid$$;
create function pg_temp.test_jwt() returns jsonb language sql stable set search_path='' as $$select jsonb_build_object('session_id',nullif(current_setting('solapath_test.sid',true),''))$$;
create function pg_temp.uid(n integer) returns uuid language sql immutable as $$select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE OR REPLACE FUNCTION pg_temp.preview_circle_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT pg_temp.test_uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv pg_temp.circle_invitations;
  v_circle pg_temp.circles;
  v_count integer;
  v_session_text text := pg_temp.test_jwt()->>'session_id';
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
  SELECT s.not_after INTO v_deadline FROM pg_temp.test_sessions s
    WHERE s.id=v_session AND s.user_id=v_uid;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_temp.profiles p JOIN pg_temp.test_users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM pg_temp.circle_invitations WHERE invite_code = v_code;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM pg_temp.circles WHERE id = v_inv.circle_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM pg_temp.circle_members m
    JOIN pg_temp.profiles p ON p.id=m.profile_id
    JOIN pg_temp.test_users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_temp.circle_members cm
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

  SELECT count(*)::integer INTO v_count FROM pg_temp.circle_members cm WHERE cm.circle_id = v_circle.id;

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
CREATE OR REPLACE FUNCTION pg_temp.accept_circle_invitation(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT pg_temp.test_uid());
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_inv pg_temp.circle_invitations;
  v_circle pg_temp.circles;
  v_count integer;
  v_session_text text := pg_temp.test_jwt()->>'session_id';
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
  PERFORM 1 FROM pg_temp.test_users u
    WHERE u.id=v_uid OR u.id IN (SELECT i.invited_by_profile_id FROM pg_temp.circle_invitations i WHERE i.invite_code=v_code)
    ORDER BY u.id FOR SHARE;
  SELECT s.not_after INTO v_deadline FROM pg_temp.test_sessions s
    WHERE s.id=v_session AND s.user_id=v_uid FOR SHARE;
  IF NOT FOUND OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_temp.profiles p JOIN pg_temp.test_users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR KEY SHARE OF p
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;

  SELECT * INTO v_inv FROM pg_temp.circle_invitations WHERE invite_code = v_code FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  SELECT * INTO v_circle FROM pg_temp.circles WHERE id = v_inv.circle_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'invalid');
  END IF;

  -- Existing members keep membership; no missing or former owner grants new access.
  IF NOT EXISTS (
    SELECT 1 FROM pg_temp.circle_members m
    JOIN pg_temp.profiles p ON p.id=m.profile_id
    JOIN pg_temp.test_users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      FOR SHARE OF m,p,u
  ) OR (v_deadline IS NOT NULL AND v_deadline<=clock_timestamp()) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_temp.circle_members cm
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

  SELECT count(*)::integer INTO v_count FROM pg_temp.circle_members cm WHERE cm.circle_id = v_circle.id;
  IF v_count >= 12 THEN
    RETURN jsonb_build_object('status', 'full');
  END IF;

  IF v_deadline IS NOT NULL AND v_deadline<=clock_timestamp() THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
  INSERT INTO pg_temp.circle_members (circle_id, profile_id, role)
  VALUES (v_circle.id, v_uid, 'MEMBER');

  UPDATE pg_temp.circle_invitations
  SET accepted_at = now(), accepted_by_profile_id = v_uid
  WHERE id = v_inv.id;

  RETURN jsonb_build_object(
    'status', 'joined',
    'circle_id', v_circle.id,
    'circle_name', v_circle.name,
    'circle_type', v_circle.circle_type
  );
END;
$$;do $cases$
declare
 n integer;
 actual jsonb;
 passed integer:=0;
 c uuid;
begin
 -- Synthetic only; never access auth.users, auth.sessions or public customer tables.
 insert into pg_temp.test_users(id) select pg_temp.uid(g) from generate_series(1,17) g;
 insert into pg_temp.profiles(id) select pg_temp.uid(g) from generate_series(1,16) g;
 update pg_temp.test_users set banned_until=clock_timestamp()+interval '1 hour' where id=pg_temp.uid(5);
 update pg_temp.test_users set deleted_at=clock_timestamp() where id=pg_temp.uid(6);
 insert into pg_temp.test_sessions values
 (pg_temp.uid(101),pg_temp.uid(1),null),
 (pg_temp.uid(102),pg_temp.uid(2),null),
 (pg_temp.uid(103),pg_temp.uid(3),clock_timestamp()+interval '1 hour'),
 (pg_temp.uid(104),pg_temp.uid(4),null),
 (pg_temp.uid(105),pg_temp.uid(3),clock_timestamp()-interval '1 second'),
 (pg_temp.uid(106),pg_temp.uid(5),null),
 (pg_temp.uid(107),pg_temp.uid(6),null),
 (pg_temp.uid(108),pg_temp.uid(17),null);
 insert into pg_temp.circles
 select pg_temp.uid(200+g), case when g in (1,2) then pg_temp.uid(90+g) else pg_temp.uid(1) end,
 'Synthetic Circle','prayer','Synthetic noncustomer description' from generate_series(1,9) g;
 insert into pg_temp.circle_members(circle_id,profile_id,role)
 values(pg_temp.uid(201),pg_temp.uid(2),'MEMBER'),
 (pg_temp.uid(203),pg_temp.uid(1),'MEMBER'),
 (pg_temp.uid(204),pg_temp.uid(1),'OWNER'),
 (pg_temp.uid(205),pg_temp.uid(1),'OWNER'),
 (pg_temp.uid(206),pg_temp.uid(1),'OWNER'),
 (pg_temp.uid(207),pg_temp.uid(1),'OWNER'),
 (pg_temp.uid(208),pg_temp.uid(1),'OWNER'),
 (pg_temp.uid(209),pg_temp.uid(1),'OWNER'),
 (pg_temp.uid(209),pg_temp.uid(2),'MEMBER');
 insert into pg_temp.circle_members(circle_id,profile_id,role)
 select pg_temp.uid(208),pg_temp.uid(g),'MEMBER' from generate_series(5,15) g;
 insert into pg_temp.circle_invitations(id,circle_id,invited_by_profile_id,invite_code)
 select pg_temp.uid(300+g),pg_temp.uid(200+g),
 case when g in (1,2) then pg_temp.uid(90+g) when g=4 then pg_temp.uid(2) else pg_temp.uid(1) end,
 lpad(g::text,24,'0') from generate_series(1,9) g;
 update pg_temp.circle_invitations set revoked_at=clock_timestamp() where id=pg_temp.uid(306);
 update pg_temp.circle_invitations set expires_at=clock_timestamp()-interval '1 second' where id=pg_temp.uid(307);
 -- Caller identity/session proof.
 perform set_config('solapath_test.uid',pg_temp.uid(3)::text,true);
 foreach n in array array[0,104,105,199] loop
   perform set_config('solapath_test.sid',case when n=0 then '' else pg_temp.uid(n)::text end,true);
   if pg_temp.preview_circle_invitation(lpad('5',24,'0')) is distinct from '{"status":"invalid"}'::jsonb
      or pg_temp.accept_circle_invitation(lpad('5',24,'0')) is distinct from '{"status":"invalid"}'::jsonb then raise exception 'missing/wrong/expired/revoked session'; end if;
   passed:=passed+2;
 end loop;
 perform set_config('solapath_test.sid','malformed',true);
 if pg_temp.preview_circle_invitation(lpad('5',24,'0')) is distinct from '{"status":"invalid"}'::jsonb
 or pg_temp.accept_circle_invitation(lpad('5',24,'0')) is distinct from '{"status":"invalid"}'::jsonb then raise exception 'malformed session'; end if;
 passed:=passed+2;
 -- Banned, soft-deleted, and profile-less.
 foreach n in array array[5,6,17] loop
  perform set_config('solapath_test.uid',pg_temp.uid(n)::text,true);
  perform set_config('solapath_test.sid',pg_temp.uid(case when n=5 then 106 when n=6 then 107 else 108 end)::text,true);
  if pg_temp.preview_circle_invitation(lpad('5',24,'0')) is distinct from '{"status":"invalid"}'::jsonb
  or pg_temp.accept_circle_invitation(lpad('5',24,'0')) is distinct from '{"status":"invalid"}'::jsonb then raise exception 'inactive caller'; end if;
  passed:=passed+2;
 end loop;
 perform set_config('solapath_test.uid',pg_temp.uid(3)::text,true);
 perform set_config('solapath_test.sid',pg_temp.uid(103)::text,true);
 foreach n in array array[1,2,3,4] loop
   if pg_temp.preview_circle_invitation(lpad(n::text,24,'0')) is distinct from '{"status":"invalid"}'::jsonb
   or pg_temp.accept_circle_invitation(lpad(n::text,24,'0')) is distinct from '{"status":"invalid"}'::jsonb then raise exception 'missing owner/current role/inviter guard'; end if;
   passed:=passed+2;
 end loop;
 -- No failed attempt accepted or joined; preexisting survivor preserved.
 if exists(select from pg_temp.circle_invitations where accepted_at is not null)
 or exists(select from pg_temp.circle_members where profile_id=pg_temp.uid(3)) then raise exception 'failed request wrote a row'; end if;
 passed:=passed+2;
 if not exists(select from pg_temp.circle_members where circle_id=pg_temp.uid(201) and profile_id=pg_temp.uid(2) and role='MEMBER') then raise exception 'survivor removed'; end if;
 passed:=passed+1;
 -- Anonymous and malformed code must not reveal the Circle.
 perform set_config('solapath_test.uid','',true);
 begin perform pg_temp.preview_circle_invitation(lpad('5',24,'0')); raise exception 'anonymous preview accepted'; exception when insufficient_privilege then null; end;
 begin perform pg_temp.accept_circle_invitation(lpad('5',24,'0')); raise exception 'anonymous accept allowed'; exception when insufficient_privilege then null; end;
 passed:=passed+2;
 perform set_config('solapath_test.uid',pg_temp.uid(3)::text,true);
 perform set_config('solapath_test.sid',pg_temp.uid(103)::text,true);
 if pg_temp.preview_circle_invitation('bad') is distinct from '{"status":"invalid"}'::jsonb
 or pg_temp.accept_circle_invitation('bad') is distinct from '{"status":"invalid"}'::jsonb then raise exception 'malformed invite'; end if;
 passed:=passed+2;
 -- Normal lifecycle and capacity preserved.
 if pg_temp.preview_circle_invitation(lpad('6',24,'0'))->>'status' IS DISTINCT FROM 'revoked'
 or pg_temp.accept_circle_invitation(lpad('6',24,'0'))->>'status' IS DISTINCT FROM 'revoked' then raise exception 'revoked'; end if;
 passed:=passed+2;
 if pg_temp.preview_circle_invitation(lpad('7',24,'0'))->>'status' IS DISTINCT FROM 'expired'
 or pg_temp.accept_circle_invitation(lpad('7',24,'0'))->>'status' IS DISTINCT FROM 'expired' then raise exception 'expired'; end if;
 passed:=passed+2;
 if pg_temp.preview_circle_invitation(lpad('8',24,'0'))->>'status' IS DISTINCT FROM 'full'
 or pg_temp.accept_circle_invitation(lpad('8',24,'0'))->>'status' IS DISTINCT FROM 'full' then raise exception 'capacity'; end if;
 passed:=passed+2;
 if pg_temp.preview_circle_invitation(lpad('5',24,'0'))->>'status' IS DISTINCT FROM 'valid'
 or pg_temp.accept_circle_invitation(lpad('5',24,'0'))->>'status' IS DISTINCT FROM 'joined' then raise exception 'valid invitation'; end if;
 passed:=passed+2;
 if (select count(*) from pg_temp.circle_invitations where accepted_at is not null and accepted_by_profile_id=pg_temp.uid(3))<>1 then raise exception 'one acceptance'; end if;
 passed:=passed+1;
 perform set_config('solapath_test.uid',pg_temp.uid(4)::text,true);
 perform set_config('solapath_test.sid',pg_temp.uid(104)::text,true);
 if pg_temp.preview_circle_invitation(lpad('5',24,'0'))->>'status' IS DISTINCT FROM 'used'
 or pg_temp.accept_circle_invitation(lpad('5',24,'0'))->>'status' IS DISTINCT FROM 'used' then raise exception 'replay'; end if;
 passed:=passed+2;
 perform set_config('solapath_test.uid',pg_temp.uid(2)::text,true);
 perform set_config('solapath_test.sid',pg_temp.uid(102)::text,true);
 if pg_temp.preview_circle_invitation(lpad('9',24,'0'))->>'status' IS DISTINCT FROM 'already_member'
 or pg_temp.accept_circle_invitation(lpad('9',24,'0'))->>'status' IS DISTINCT FROM 'already_member' then raise exception 'existing member'; end if;
 passed:=passed+2;
 -- Recheck revoked session after earlier successful operations.
 delete from pg_temp.test_sessions where id=pg_temp.uid(102);
 if pg_temp.preview_circle_invitation(lpad('9',24,'0')) is distinct from '{"status":"invalid"}'::jsonb
 or pg_temp.accept_circle_invitation(lpad('9',24,'0')) is distinct from '{"status":"invalid"}'::jsonb then raise exception 'deleted session remained admitted'; end if;
 passed:=passed+2;
 perform set_config('solapath_test.passed',passed::text,true);
end $cases$;
select current_setting('solapath_test.passed')::int passed,
 (select count(*) from pg_temp.circle_invitations where accepted_at is not null) accepted_count,
 (select count(*) from pg_temp.circle_members where circle_id=pg_temp.uid(201) and profile_id=pg_temp.uid(2)) survivor_count;
rollback;
