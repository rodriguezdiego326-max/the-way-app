-- DISPOSABLE SYNTHETIC FIXTURE ONLY; never install on a hosted project.
-- Generic scope, not SOLAPATH's complete production schema.
BEGIN;
DO $$BEGIN
 IF inet_server_addr() IS NOT NULL OR current_setting('server_version_num')::int/10000<>17 OR EXISTS(SELECT FROM auth.users) OR EXISTS(SELECT FROM storage.objects) OR to_regnamespace('fixture') IS NOT NULL THEN RAISE EXCEPTION 'wrong fixture'; END IF;
END$$;
CREATE ROLE fixture_route NOLOGIN;
CREATE ROLE fixture_observer NOLOGIN;
CREATE ROLE fixture_eraser NOLOGIN;
CREATE ROLE fixture_writer NOLOGIN;
CREATE ROLE fixture_support NOLOGIN;
CREATE SCHEMA fixture;
REVOKE ALL ON SCHEMA fixture FROM PUBLIC;
GRANT USAGE ON SCHEMA fixture TO fixture_route,fixture_observer,fixture_eraser,fixture_writer,fixture_support,authenticated,supabase_storage_admin;
CREATE TABLE fixture.closure(
 owner uuid PRIMARY KEY, sid uuid NOT NULL, cid uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(), lease uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(), receipt text UNIQUE NOT NULL CHECK(receipt~'^[a-f0-9]{64}$'),
 receipt_expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '24 hours'),
 state text NOT NULL DEFAULT 'fenced' CHECK(state IN ('fenced','data_committed','auth_authorized','confirmed')),
 storage_seen boolean NOT NULL DEFAULT false,data_seen boolean NOT NULL DEFAULT false,final_seen boolean NOT NULL DEFAULT false,
 finalizer uuid UNIQUE, auth_claimed boolean NOT NULL DEFAULT false
);
CREATE TABLE fixture.personal(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, body text NOT NULL);
ALTER TABLE fixture.closure ENABLE ROW LEVEL SECURITY;
ALTER TABLE fixture.personal ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE ON fixture.personal TO fixture_writer;
CREATE POLICY fixture_writer_personal ON fixture.personal FOR ALL TO fixture_writer USING(true) WITH CHECK(true);
CREATE FUNCTION fixture.owner_lock(o uuid) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF o IS NULL OR current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'fixture lock scope'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('solapath:closure:v2:'||o::text,0));
END$$;
CREATE FUNCTION fixture.open_owner(o uuid) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path='' AS $$SELECT o IS NOT NULL AND NOT EXISTS(SELECT FROM fixture.closure WHERE owner=o)$$;
CREATE FUNCTION fixture.actor_open(owner_path text) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid:=auth.uid(); s text:=auth.jwt()->>'session_id';
BEGIN
 IF o IS NULL OR owner_path IS DISTINCT FROM o::text OR s IS NULL OR s!~'^[a-f0-9-]{36}$' THEN RETURN false; END IF;
 RETURN fixture.open_owner(o) AND EXISTS(SELECT FROM auth.sessions ss JOIN auth.users u ON u.id=ss.user_id WHERE ss.id=s::uuid AND ss.user_id=o AND (ss.not_after IS NULL OR ss.not_after>clock_timestamp()) AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp()));
END$$;
CREATE FUNCTION fixture.guard_personal() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF TG_OP='UPDATE' AND OLD.owner<>NEW.owner THEN RAISE EXCEPTION 'owner replacement denied' USING ERRCODE='42501'; END IF;
 PERFORM fixture.owner_lock(NEW.owner);
 IF NOT fixture.open_owner(NEW.owner) THEN RAISE EXCEPTION 'closure pending' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END$$;
CREATE TRIGGER fixture_personal_guard BEFORE INSERT OR UPDATE ON fixture.personal FOR EACH ROW EXECUTE FUNCTION fixture.guard_personal();
-- Actual source bucket already created by exact Storage owner; no duplicate write here.
-- Actual Storage API has role-scoped RLS. Service-role bypass of RLS is
-- covered for I/U by a path-bound transaction trigger; ordinary owner reads
-- and deletes are denied after fence. Only provider cleanup service deletes.
CREATE FUNCTION fixture.guard_storage() RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE o uuid; p text;
BEGIN
 IF NEW.bucket_id<>'sermon-transcription-temp' OR NEW.bucket_id IS NULL THEN RAISE EXCEPTION 'unadmitted fixture bucket' USING ERRCODE='42501'; END IF;
 p:=split_part(NEW.name,'/',1);
 IF p!~'^[a-f0-9-]{36}$' THEN RAISE EXCEPTION 'owner path' USING ERRCODE='42501'; END IF;
 o:=p::uuid;
 IF NEW.name !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}/part-([0-9]|10|11)\.m4a$' THEN RAISE EXCEPTION 'fixture path' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' AND (OLD.name IS DISTINCT FROM NEW.name OR OLD.bucket_id IS DISTINCT FROM NEW.bucket_id) THEN RAISE EXCEPTION 'owner replacement denied' USING ERRCODE='42501'; END IF;
 PERFORM fixture.owner_lock(o);
 IF NOT fixture.open_owner(o) THEN RAISE EXCEPTION 'closure pending' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END$$;
CREATE FUNCTION fixture.prepare(o uuid,s uuid,h text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x fixture.closure%ROWTYPE;
BEGIN
 PERFORM fixture.owner_lock(o);
 IF NOT EXISTS(SELECT FROM auth.sessions ss JOIN auth.users u ON u.id=ss.user_id WHERE ss.id=s AND ss.user_id=o AND (ss.not_after IS NULL OR ss.not_after>clock_timestamp()) AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())) THEN RETURN NULL; END IF;
 SELECT * INTO x FROM fixture.closure WHERE owner=o FOR UPDATE;
 IF FOUND THEN IF x.sid=s AND x.receipt=h THEN RETURN x.cid; ELSE RETURN NULL; END IF; END IF;
 INSERT INTO fixture.closure(owner,sid,receipt) VALUES(o,s,h) RETURNING * INTO x; RETURN x.cid;
END$$;
CREATE FUNCTION fixture.state(o uuid,c uuid,s uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('owner',x.owner,'closure',x.cid,'session',x.sid,'state',x.state,'lease',x.lease,'finalizer',x.finalizer,'claimed',x.auth_claimed,
 'sessionBound',EXISTS(SELECT FROM auth.sessions WHERE id=s AND user_id=o AND (not_after IS NULL OR not_after>clock_timestamp())),
 'writersFenced',true,'allWorkSettled',true,'storageObservation',x.storage_seen,'sharedRecordsDispositionApproved',true,'retentionDispositionApproved',true,
 'independentDataObservation',x.data_seen,'independentFinalObservation',x.final_seen,
 'authAbsent',NOT EXISTS(SELECT FROM auth.users WHERE id=o),'sessionsAbsent',NOT EXISTS(SELECT FROM auth.sessions WHERE user_id=o),
 'profileAbsent',NOT EXISTS(SELECT FROM fixture.personal WHERE owner=o))
 FROM fixture.closure x WHERE x.owner=o AND x.cid=c AND x.sid=s
$$;
-- The test provider uses only this local private FILE bucket, no multipart or
-- version-enabled fixture. Missing optional old-version flags are normalized
-- only inside this pinned fixture. They are not proof about hosted versions.
CREATE FUNCTION fixture.inventory(o uuid,c uuid,s uuid,l uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE out_rows jsonb;
BEGIN
 IF NOT EXISTS(SELECT FROM fixture.closure x WHERE x.owner=o AND x.cid=c AND x.sid=s AND x.lease=l) THEN RAISE EXCEPTION 'scope unavailable' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(q.obj ORDER BY q.id),'[]'::jsonb) INTO out_rows FROM
 (SELECT z.id,jsonb_build_object('id',z.id,'bucket_id',z.bucket_id,'name',z.name,'owner',z.owner::text,'owner_id',z.owner_id,'version',to_jsonb(z)->>'version','archived_at',to_jsonb(z)->>'archived_at','is_versioned',coalesce((to_jsonb(z)->>'is_versioned')::boolean,false),'is_delete_marker',coalesce((to_jsonb(z)->>'is_delete_marker')::boolean,false)) obj
 FROM storage.objects z WHERE z.owner=o OR z.owner_id=o::text OR split_part(z.name,'/',1)=o::text ORDER BY z.id LIMIT 1201) q;
 RETURN out_rows;
END$$;
CREATE FUNCTION fixture.observe_storage(o uuid,c uuid,s uuid,l uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF EXISTS(SELECT FROM storage.objects z WHERE z.owner=o OR z.owner_id=o::text OR split_part(z.name,'/',1)=o::text) THEN RETURN false; END IF;
 UPDATE fixture.closure SET storage_seen=true WHERE owner=o AND cid=c AND sid=s AND lease=l AND state='fenced'; RETURN FOUND;
END$$;
CREATE FUNCTION fixture.commit_data(o uuid,c uuid,s uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
 PERFORM fixture.owner_lock(o);
 PERFORM 1 FROM fixture.closure WHERE owner=o AND cid=c AND sid=s AND state='fenced' AND storage_seen FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM storage.objects z WHERE z.owner=o OR z.owner_id=o::text OR split_part(z.name,'/',1)=o::text) OR NOT EXISTS(SELECT FROM auth.sessions WHERE id=s AND user_id=o AND (not_after IS NULL OR not_after>clock_timestamp())) THEN RETURN false; END IF;
 -- Exact synthetic app-owned rows, not production retention/disposition.
 IF EXISTS(SELECT FROM private.welcome_email_jobs j WHERE j.user_id=o AND (j.status<>'suppressed' OR j.attempts<>0 OR j.attempt_token IS NOT NULL OR j.lease_until IS NOT NULL)) THEN RETURN false; END IF;
 DELETE FROM private.welcome_email_jobs WHERE user_id=o AND status='suppressed' AND attempts=0;
 DELETE FROM public.sermon_notes WHERE profile_id=o;
 DELETE FROM public.profiles WHERE id=o;
 DELETE FROM fixture.personal WHERE owner=o;
 UPDATE fixture.closure SET state='data_committed' WHERE owner=o AND cid=c AND sid=s; RETURN FOUND;
END$$;
CREATE FUNCTION fixture.observe_data(o uuid,c uuid,s uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF EXISTS(SELECT FROM fixture.personal WHERE owner=o) OR EXISTS(SELECT FROM public.profiles WHERE id=o) OR EXISTS(SELECT FROM public.sermon_notes WHERE profile_id=o) OR EXISTS(SELECT FROM private.welcome_email_jobs WHERE user_id=o) THEN RETURN false; END IF;
 UPDATE fixture.closure SET data_seen=true WHERE owner=o AND cid=c AND sid=s AND state='data_committed' AND storage_seen; RETURN FOUND;
END$$;
CREATE FUNCTION fixture.authorize_auth(o uuid,c uuid,s uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f uuid; BEGIN
 PERFORM fixture.owner_lock(o);
 UPDATE fixture.closure SET state='auth_authorized',finalizer=gen_random_uuid() WHERE owner=o AND cid=c AND sid=s AND state='data_committed' AND storage_seen AND data_seen AND EXISTS(SELECT FROM auth.sessions WHERE id=s AND user_id=o) RETURNING finalizer INTO f;
 RETURN f;
END$$;
CREATE FUNCTION fixture.claim_auth(o uuid,c uuid,s uuid,f uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
 UPDATE fixture.closure SET auth_claimed=true WHERE owner=o AND cid=c AND sid=s AND finalizer=f AND state='auth_authorized' AND NOT auth_claimed; RETURN FOUND;
END$$;
CREATE FUNCTION fixture.observe_final(o uuid,c uuid,s uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN
 IF EXISTS(SELECT FROM auth.users WHERE id=o) OR EXISTS(SELECT FROM auth.sessions WHERE user_id=o) OR EXISTS(SELECT FROM auth.identities WHERE user_id=o) OR EXISTS(SELECT FROM auth.refresh_tokens WHERE user_id::text=o::text) OR EXISTS(SELECT FROM fixture.personal WHERE owner=o) OR EXISTS(SELECT FROM public.profiles WHERE id=o) OR EXISTS(SELECT FROM public.sermon_notes WHERE profile_id=o) OR EXISTS(SELECT FROM private.welcome_email_jobs WHERE user_id=o) OR EXISTS(SELECT FROM storage.objects z WHERE z.owner=o OR z.owner_id=o::text OR split_part(z.name,'/',1)=o::text) THEN RETURN false; END IF;
 UPDATE fixture.closure SET state='confirmed',final_seen=true WHERE owner=o AND cid=c AND sid=s AND state='auth_authorized' AND storage_seen AND data_seen AND auth_claimed; RETURN FOUND;
END$$;
-- Synthetic support receipt: only coarse database state, never provider proof or identifiers.
CREATE FUNCTION fixture.receipt_status(d text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('status',
 CASE WHEN x.state='confirmed' AND x.storage_seen AND x.data_seen AND x.final_seen AND x.auth_claimed
 THEN 'database_confirmation_only' ELSE 'awaiting_independent_observation' END,
 'providerConfirmed',false,'accountDeletionComplete',false)
 FROM fixture.closure x WHERE x.receipt=d AND x.receipt_expires_at>clock_timestamp()),
 jsonb_build_object('status','receipt_unavailable'))
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA fixture FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION fixture.actor_open(text) TO authenticated,supabase_storage_admin;
GRANT EXECUTE ON FUNCTION fixture.guard_storage() TO supabase_storage_admin;
GRANT EXECUTE ON FUNCTION fixture.prepare(uuid,uuid,text),fixture.state(uuid,uuid,uuid),fixture.commit_data(uuid,uuid,uuid),fixture.authorize_auth(uuid,uuid,uuid) TO fixture_route;
GRANT EXECUTE ON FUNCTION fixture.state(uuid,uuid,uuid),fixture.inventory(uuid,uuid,uuid,uuid),fixture.observe_storage(uuid,uuid,uuid,uuid),fixture.observe_data(uuid,uuid,uuid),fixture.observe_final(uuid,uuid,uuid) TO fixture_observer;
GRANT EXECUTE ON FUNCTION fixture.claim_auth(uuid,uuid,uuid,uuid) TO fixture_eraser;
GRANT EXECUTE ON FUNCTION fixture.receipt_status(text) TO fixture_support;
COMMIT;
