-- REVIEW CANDIDATE ONLY. Target staging axlfbhiedcrefyffmfvs; not authorized/applied.
-- No row cleanup, send endpoint, scheduler, login or credentials.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='5s';SET LOCAL idle_in_transaction_session_timeout='30s';
DO $preflight$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('unsubscribe_retention_candidate','retention_operator_api'))
 OR EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('retention_operator','retention_executor'))
 THEN RAISE EXCEPTION 'retention_object_collision';END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('private','public') AND p.proname IN ('communication_email_address_hash','communication_email_eligible','communication_email_revoke_preference','communication_capture_audit','communication_owner_test_guard_transition','communication_branded_owner_unsubscribe','communication_email_test_unsubscribe')) THEN RAISE EXCEPTION 'communications_function_collision';END IF;
 IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='private' AND tablename='communication_email_unsubscribe_tests') THEN RAISE EXCEPTION 'unexpected_retention_policy';END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='private' AND c.relname='communication_email_unsubscribe_tests' AND c.relrowsecurity) THEN RAISE EXCEPTION 'target_rls_required';END IF;
END $preflight$;
SELECT 'auth.uid()'::regprocedure,'auth.users'::regclass,'public.profiles'::regclass,'private.communication_preferences'::regclass,'private.communication_email_enrollments'::regclass,'private.communication_email_unsubscribe_tests'::regclass;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='id' AND NOT attisdropped AND format_type(atttypid,atttypmod)='uuid') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='email' AND NOT attisdropped AND format_type(atttypid,atttypmod)='character varying(255)') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='email_confirmed_at' AND NOT attisdropped AND format_type(atttypid,atttypmod)='timestamp with time zone') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='banned_until' AND NOT attisdropped AND format_type(atttypid,atttypmod)='timestamp with time zone') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='deleted_at' AND NOT attisdropped AND format_type(atttypid,atttypmod)='timestamp with time zone') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='auth.users'::regclass AND attname='is_anonymous' AND NOT attisdropped AND format_type(atttypid,atttypmod)='boolean') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_email_enrollments'::regclass AND attname='profile_id' AND NOT attisdropped AND format_type(atttypid,atttypmod)='uuid') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_email_enrollments'::regclass AND attname='generation' AND NOT attisdropped AND format_type(atttypid,atttypmod)='uuid') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_email_enrollments'::regclass AND attname='address_hash' AND NOT attisdropped AND format_type(atttypid,atttypmod)='text') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_email_enrollments'::regclass AND attname='enrolled_at' AND NOT attisdropped AND format_type(atttypid,atttypmod)='timestamp with time zone') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_email_enrollments'::regclass AND attname='revoked_at' AND NOT attisdropped AND format_type(atttypid,atttypmod)='timestamp with time zone') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_preferences'::regclass AND attname='profile_id' AND NOT attisdropped AND format_type(atttypid,atttypmod)='uuid') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_preferences'::regclass AND attname='channel' AND NOT attisdropped AND format_type(atttypid,atttypmod)='text') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_preferences'::regclass AND attname='opted_in' AND NOT attisdropped AND format_type(atttypid,atttypmod)='boolean') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='private.communication_preferences'::regclass AND attname='updated_at' AND NOT attisdropped AND format_type(atttypid,atttypmod)='timestamp with time zone') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='id' AND NOT attisdropped AND format_type(atttypid,atttypmod)='uuid') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='onboarding_completed' AND NOT attisdropped AND format_type(atttypid,atttypmod)='boolean') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.profiles'::regclass AND attname='app_language' AND NOT attisdropped AND format_type(atttypid,atttypmod)='text') THEN RAISE EXCEPTION 'required_column_mismatch';END IF;END$$;

create table private.communication_drafts (
 id uuid primary key,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 revision integer not null default 1 check(revision>0),
 channel text not null check(channel in ('in_app','email','push')),
 audience text not null check(audience in ('all','en','es')),
 title_en text not null check(char_length(title_en) between 1 and 120 and btrim(title_en)<>''),
 body_en text not null check(char_length(body_en) between 1 and 2000 and btrim(body_en)<>''),
 title_es text not null check(char_length(title_es) between 1 and 120 and btrim(title_es)<>''),
 body_es text not null check(char_length(body_es) between 1 and 2000 and btrim(body_es)<>''),
 archived boolean not null default false
);
alter table private.communication_drafts enable row level security;
revoke all on private.communication_drafts from public,anon,authenticated,service_role;

create table private.communication_branded_owner_attempts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null, draft_id uuid not null references private.communication_drafts(id),
 draft_revision integer not null check(draft_revision>0), language text not null check(language in ('en','es')),
 generation uuid not null, address_hash text not null check(length(address_hash)=64),
 footer_hash text not null check(length(footer_hash)=64),
 status text not null default 'reserved' check(status in ('reserved','attempting','accepted','failed','unknown','blocked')),
 created_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
 token_hash text unique check(token_hash is null or length(token_hash)=64), token_expires_at timestamptz, unsubscribed_at timestamptz,
 unique(owner_id,draft_id,draft_revision,language)
);
alter table private.communication_branded_owner_attempts enable row level security;
revoke all on private.communication_branded_owner_attempts from public,anon,authenticated,service_role;

create table private.communication_audit_events (
 id bigint generated always as identity primary key,
 recorded_at timestamptz not null default clock_timestamp(),
 actor_id uuid,
 actor_kind text not null check(actor_kind in ('authenticated_context','backend_context')),
 campaign_owner_id uuid,
 draft_id uuid,
 revision integer check(revision>0),
 channel text not null check(channel in ('in_app','email','push','control')),
 event_type text not null check(event_type in (
  'draft_created','draft_revised','draft_archived','plan_prepared','plan_cancelled',
  'plan_reviewed','publication_reviewed','publication_armed','publication_published',
  'publication_withdrawn','push_reviewed','push_rehearsed',
  'owner_external_test_status','owner_branded_email_status','campaign_paused','campaign_resumed'
 )),
 outcome text not null check(outcome in ('recorded','no_send','published','withdrawn',
  'reserved','attempting','accepted','failed','unknown','blocked')),
 source_id uuid not null,
 check((actor_id is null)=(actor_kind='backend_context')),
 check((channel='control' and draft_id is null and revision is null and event_type in ('campaign_paused','campaign_resumed')) or
 (channel<>'control' and draft_id is not null and revision is not null and event_type not in ('campaign_paused','campaign_resumed')))
);
alter table private.communication_audit_events enable row level security;
revoke all on private.communication_audit_events from public,anon,authenticated,service_role;

create table private.communication_owner_test_guard (
 owner_id uuid not null references auth.users(id) on delete cascade,
 draft_id uuid not null,
 channel text not null check(channel in ('email','push')),
 source_kind text not null check(source_kind in ('external','branded')),
 source_id uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 primary key(owner_id,draft_id,channel),
 unique(source_kind,source_id),
 check(source_kind<>'branded' or channel='email')
);
alter table private.communication_owner_test_guard enable row level security;
revoke all on private.communication_owner_test_guard from public,anon,authenticated,service_role;

create function private.communication_email_address_hash(p_email text)
returns text language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(p_email,'UTF8')),'hex')
$$;

create function private.communication_email_eligible(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p join auth.users u on u.id=p.id
 join private.communication_preferences x on x.profile_id=p.id and x.channel='email' and x.opted_in
 join private.communication_email_enrollments e on e.profile_id=p.id and e.revoked_at is null
 where p.id=p_user and p.onboarding_completed is true and p.app_language in ('en','es')
 and u.deleted_at is null and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now())
 and u.email_confirmed_at is not null and u.email ~ '^[^[:space:][:cntrl:],;<>@"\\]+@[^[:space:][:cntrl:],;<>@"\\]+[.][^[:space:][:cntrl:],;<>@"\\]+$'
 and e.address_hash=private.communication_email_address_hash(u.email))
$$;

create function private.communication_email_revoke_preference()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.channel='email' and old.opted_in and (tg_op='DELETE' or new.opted_in is distinct from true) then
  update private.communication_email_enrollments set revoked_at=coalesce(revoked_at,clock_timestamp()) where profile_id=old.profile_id;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end;
$$;
CREATE TRIGGER communication_email_revoke_preference AFTER UPDATE OF opted_in OR DELETE ON private.communication_preferences FOR EACH ROW EXECUTE FUNCTION private.communication_email_revoke_preference();
REVOKE ALL ON SEQUENCE private.communication_audit_events_id_seq FROM public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.communication_capture_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 d uuid; rev integer; ch text; event_name text; result_name text:='recorded';
 source uuid; owner_ref uuid; plan_ref uuid; actor uuid:=auth.uid();
begin
 if tg_table_schema <> 'private' then raise exception 'invalid_audit_source';end if;
 case tg_table_name
 when 'communication_drafts' then
  d:=new.id; rev:=new.revision; ch:=new.channel; source:=new.id; owner_ref:=new.created_by;
  if tg_op='INSERT' then event_name:='draft_created';
  elsif new.archived and not old.archived then event_name:='draft_archived';
  elsif new.revision is distinct from old.revision then event_name:='draft_revised';
  else return new;end if;
 when 'communication_campaign_plans' then
  d:=new.draft_id; rev:=new.revision; ch:=new.channel; source:=new.id; owner_ref:=new.owner_id;
  if tg_op='INSERT' then event_name:='plan_prepared';
  elsif old.cancelled_at is null and new.cancelled_at is not null then event_name:='plan_cancelled';
  else return new;end if;
 when 'communication_campaign_previews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  d:=new.draft_id; rev:=new.revision; source:=new.id; owner_ref:=new.owner_id;
  select channel into strict ch from private.communication_drafts where id=d;
  event_name:='plan_reviewed';result_name:='no_send';
 when 'communication_in_app_publication_previews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='publication_reviewed';result_name:='no_send';
 when 'communication_in_app_publication_control' then
  if new.armed_preview is null or new.armed_preview is not distinct from old.armed_preview then return new;end if;
  source:=new.armed_preview;owner_ref:=new.armed_owner;
  select plan_id into strict plan_ref from private.communication_in_app_publication_previews where id=source;
  event_name:='publication_armed';result_name:='no_send';
 when 'communication_in_app_publications' then
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  if tg_op='INSERT' then event_name:='publication_published';result_name:='published';
  elsif old.withdrawn_at is null and new.withdrawn_at is not null then event_name:='publication_withdrawn';result_name:='withdrawn';
  else return new;end if;
 when 'communication_push_reviews' then
  if tg_op='UPDATE' then if new.id=old.id then return new;end if;end if;
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='push_reviewed';result_name:='no_send';
 when 'communication_push_rehearsals' then
  plan_ref:=new.plan_id; source:=new.id; owner_ref:=new.owner_id;
  event_name:='push_rehearsed';result_name:='no_send';
 when 'communication_external_tests' then
  if tg_op='UPDATE' then if new.status is not distinct from old.status then return new;end if;end if;
  d:=new.draft_id;rev:=new.draft_revision;ch:=new.channel;source:=new.id;owner_ref:=new.owner_id;
  event_name:='owner_external_test_status';result_name:=new.status;
 when 'communication_branded_owner_attempts' then
  if tg_op='UPDATE' then if new.status is not distinct from old.status then return new;end if;end if;
  d:=new.draft_id;rev:=new.draft_revision;ch:='email';source:=new.id;owner_ref:=new.owner_id;
  event_name:='owner_branded_email_status';result_name:=new.status;
 else raise exception 'invalid_audit_source';
 end case;
 if plan_ref is not null then
  select draft_id,revision,channel into strict d,rev,ch
  from private.communication_campaign_plans where id=plan_ref;
 end if;
 insert into private.communication_audit_events
 (actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
 values(actor,case when actor is null then 'backend_context' else 'authenticated_context' end,
 owner_ref,d,rev,ch,event_name,result_name,source);
 return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.communication_owner_test_guard_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare mode_name text; channel_name text; acquired uuid;
begin
 if tg_table_schema<>'private' then raise exception 'invalid_guard_source';end if;
 if tg_table_name='communication_external_tests' then mode_name:='external';channel_name:=new.channel;
 elsif tg_table_name='communication_branded_owner_attempts' then mode_name:='branded';channel_name:='email';
 else raise exception 'invalid_guard_source';end if;
 if tg_op='INSERT' then
  if new.status<>'reserved' then raise exception 'reservation_required' using errcode='42501';end if;
  insert into private.communication_owner_test_guard(owner_id,draft_id,channel,source_kind,source_id)
   values(new.owner_id,new.draft_id,channel_name,mode_name,new.id)
   on conflict(owner_id,draft_id,channel) do nothing returning source_id into acquired;
  if acquired is null then raise exception 'unresolved_owner_test' using errcode='42501';end if;
  return new;
 end if;
 if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
  or new.draft_id is distinct from old.draft_id or new.draft_revision is distinct from old.draft_revision
  or new.language is distinct from old.language then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 if mode_name='external' then
  if new.channel is distinct from old.channel then raise exception 'attempt_identity_immutable' using errcode='42501';end if;
 end if;
 if new.status is not distinct from old.status then return new;end if;
 if not ((old.status='reserved' and new.status in ('attempting','blocked'))
     or (old.status='attempting' and new.status in ('accepted','failed','unknown'))) then
  raise exception 'invalid_attempt_transition' using errcode='42501';
 end if;
 if new.status in ('accepted','failed','blocked') then
  delete from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 else
  perform 1 from private.communication_owner_test_guard
   where owner_id=new.owner_id and draft_id=new.draft_id and channel=channel_name
   and source_kind=mode_name and source_id=new.id;
  if not found then raise exception 'attempt_guard_missing' using errcode='42501';end if;
 end if;
 return new;
end;
$function$
;
CREATE OR REPLACE FUNCTION private.communication_branded_owner_unsubscribe(p_token text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid; g uuid; t private.communication_branded_owner_attempts%rowtype; token_digest text;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 token_digest:=private.communication_email_address_hash(p_token);
 select owner_id into u from private.communication_branded_owner_attempts where token_hash=token_digest;
 if u is null then return true;end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for update;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for update;
 select * into t from private.communication_branded_owner_attempts where owner_id=u and token_hash=token_digest for update;
 if not found or t.unsubscribed_at is not null or t.token_expires_at is null or t.token_expires_at<=clock_timestamp() or g is distinct from t.generation or not private.communication_email_eligible(u) then return true;end if;
 update private.communication_preferences set opted_in=false,updated_at=clock_timestamp() where profile_id=u and channel='email';
 update private.communication_branded_owner_attempts set unsubscribed_at=clock_timestamp() where id=t.id;
 return true;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.communication_email_test_unsubscribe(p_token text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t private.communication_email_unsubscribe_tests%rowtype; u uuid; g uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 select profile_id into u from private.communication_email_unsubscribe_tests where token_hash=private.communication_email_address_hash(p_token);
 if u is null then return private.communication_branded_owner_unsubscribe(p_token);end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for update;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for update;
 select * into t from private.communication_email_unsubscribe_tests where profile_id=u and token_hash=private.communication_email_address_hash(p_token) for update;
 if not found or t.used_at is not null or t.expires_at<=clock_timestamp() or g is distinct from t.generation then return true;end if;
 if not private.communication_email_eligible(u) then return true;end if;
 update private.communication_preferences set opted_in=false,updated_at=clock_timestamp() where profile_id=u and channel='email';
 update private.communication_email_unsubscribe_tests set used_at=clock_timestamp() where profile_id=u and token_hash=t.token_hash;
 return true;
end;
$function$
;
CREATE TRIGGER communication_audit_branded_tests AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_capture_audit();
CREATE TRIGGER communication_owner_test_guard_branded AFTER INSERT OR UPDATE ON private.communication_branded_owner_attempts FOR EACH ROW EXECUTE FUNCTION private.communication_owner_test_guard_transition();
REVOKE ALL ON FUNCTION private.communication_email_address_hash(text),private.communication_email_eligible(uuid),private.communication_email_revoke_preference(),private.communication_capture_audit(),private.communication_owner_test_guard_transition(),private.communication_branded_owner_unsubscribe(text),public.communication_email_test_unsubscribe(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.communication_email_test_unsubscribe(text) TO service_role;

-- OFFLINE PROTOTYPE ONLY. No migration, scheduler or production activation.
CREATE SCHEMA unsubscribe_retention_candidate;
REVOKE ALL ON SCHEMA unsubscribe_retention_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE unsubscribe_retention_candidate.controls(enabled boolean NOT NULL, restore_ready boolean NOT NULL);
INSERT INTO unsubscribe_retention_candidate.controls VALUES(false,false);
CREATE TABLE unsubscribe_retention_candidate.holds(
 profile_id uuid PRIMARY KEY, owner_ref text NOT NULL CHECK(length(owner_ref)>0),
 review_at timestamptz NOT NULL, released_at timestamptz
);
ALTER TABLE unsubscribe_retention_candidate.controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE unsubscribe_retention_candidate.holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA unsubscribe_retention_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION unsubscribe_retention_candidate.due(issued timestamptz, expiry timestamptz, used timestamptz, at_time timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(isfinite(issued) AND isfinite(expiry) AND isfinite(at_time)
 AND expiry>=issued AND (used IS NULL OR (isfinite(used) AND used>=issued))
 AND greatest(expiry,used)<=at_time-interval '2160 hours',false)
$$;
-- Require caller-established deadlines before the statement starts.
CREATE FUNCTION unsubscribe_retention_candidate.require_bounded_context()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE statement_ms bigint; lock_ms bigint; idle_ms bigint;
BEGIN
 SELECT setting::bigint INTO statement_ms FROM pg_settings WHERE name='statement_timeout';
 SELECT setting::bigint INTO lock_ms FROM pg_settings WHERE name='lock_timeout';
 SELECT setting::bigint INTO idle_ms FROM pg_settings WHERE name='idle_in_transaction_session_timeout';
 IF statement_ms IS NULL OR statement_ms NOT BETWEEN 1 AND 30000
 OR lock_ms IS NULL OR lock_ms NOT BETWEEN 1 AND 5000
 OR idle_ms IS NULL OR idle_ms NOT BETWEEN 1 AND 30000 THEN
  RAISE EXCEPTION 'retention_deadline_required';
 END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'retention_read_committed_required';
 END IF;
END $$;
-- Private plan snapshots contain sensitive internal fields; never publish or expose them.
CREATE FUNCTION unsubscribe_retention_candidate.plan(batch_size integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 PERFORM unsubscribe_retention_candidate.require_bounded_context();
 IF batch_size IS NULL OR batch_size<1 OR batch_size>100 THEN RAISE EXCEPTION 'invalid_batch_size'; END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY profile_id),'[]'::jsonb) INTO result FROM (
 SELECT t.profile_id,to_jsonb(t) row_data FROM private.communication_email_unsubscribe_tests t
 WHERE unsubscribe_retention_candidate.due(t.issued_at,t.expires_at,t.used_at,clock_timestamp())
 AND NOT EXISTS(SELECT 1 FROM unsubscribe_retention_candidate.holds h WHERE h.profile_id=t.profile_id AND h.released_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM private.communication_branded_owner_attempts b WHERE b.token_hash=t.token_hash)
 ORDER BY t.profile_id LIMIT batch_size) q;
 RETURN result;
END $$;
CREATE FUNCTION unsubscribe_retention_candidate.apply_plan(plan jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE item jsonb; current_row private.communication_email_unsubscribe_tests%rowtype; removed integer:=0;
BEGIN
 PERFORM unsubscribe_retention_candidate.require_bounded_context();
 LOCK TABLE unsubscribe_retention_candidate.controls IN SHARE MODE;
 IF (SELECT count(*) FROM unsubscribe_retention_candidate.controls WHERE enabled AND restore_ready)<>1
 OR (SELECT count(*) FROM unsubscribe_retention_candidate.controls)<>1 THEN RAISE EXCEPTION 'retention_activation_blocked'; END IF;
 IF jsonb_typeof(plan) IS DISTINCT FROM 'array' OR jsonb_array_length(plan)>100 THEN RAISE EXCEPTION 'invalid_plan'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(plan))<>(SELECT count(DISTINCT value->>'profile_id') FROM jsonb_array_elements(plan)) THEN RAISE EXCEPTION 'invalid_plan'; END IF;
 -- Serialize hold additions and branded-token mutations with this bounded transaction.
 LOCK TABLE unsubscribe_retention_candidate.holds,private.communication_branded_owner_attempts IN SHARE MODE;
 FOR item IN SELECT value FROM jsonb_array_elements(plan) ORDER BY value->>'profile_id' LOOP
  SELECT * INTO current_row FROM private.communication_email_unsubscribe_tests WHERE profile_id=(item->>'profile_id')::uuid FOR UPDATE;
  IF NOT FOUND OR to_jsonb(current_row) IS DISTINCT FROM item THEN CONTINUE; END IF;
  IF NOT unsubscribe_retention_candidate.due(current_row.issued_at,current_row.expires_at,current_row.used_at,clock_timestamp()) THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM unsubscribe_retention_candidate.holds h WHERE h.profile_id=current_row.profile_id AND h.released_at IS NULL)
  OR EXISTS(SELECT 1 FROM private.communication_branded_owner_attempts b WHERE b.token_hash=current_row.token_hash) THEN CONTINUE; END IF;
  DELETE FROM private.communication_email_unsubscribe_tests WHERE profile_id=current_row.profile_id;
  removed:=removed+1;
 END LOOP;
 RETURN removed;
END $$;
-- Count-only operator boundary. Plans never leave this database call.
-- This remains an invoker-only offline candidate; no hosted role is granted access.
CREATE FUNCTION unsubscribe_retention_candidate.preview_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 RETURN jsonb_array_length(unsubscribe_retention_candidate.plan(batch_size));
END $$;
CREATE FUNCTION unsubscribe_retention_candidate.run_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE private_plan jsonb;
BEGIN
 private_plan:=unsubscribe_retention_candidate.plan(batch_size);
 RETURN unsubscribe_retention_candidate.apply_plan(private_plan);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA unsubscribe_retention_candidate FROM PUBLIC,anon,authenticated,service_role;

-- DISPOSABLE TEST DATABASE ONLY. No login, credentials, API grant or hosted migration.
CREATE ROLE retention_operator NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA retention_operator_api;
REVOKE ALL ON SCHEMA retention_operator_api FROM PUBLIC,anon,authenticated,service_role;
-- Definer is the isolated installer/table owner. Hosted deployment requires a reviewed
-- dedicated execution owner; this does not qualify the installer's production privilege.
CREATE FUNCTION retention_operator_api.preview_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT unsubscribe_retention_candidate.preview_batch(batch_size)
$$;
CREATE FUNCTION retention_operator_api.run_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT unsubscribe_retention_candidate.run_batch(batch_size)
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA retention_operator_api FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA retention_operator_api TO retention_operator;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA retention_operator_api TO retention_operator;

-- Dedicated non-login execution owner for this isolated adapter.
CREATE ROLE retention_executor NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA private,unsubscribe_retention_candidate,retention_operator_api TO retention_executor;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA unsubscribe_retention_candidate TO retention_executor;
GRANT SELECT,DELETE ON private.communication_email_unsubscribe_tests TO retention_executor;
-- PostgreSQL SHARE table locks require a write privilege. RLS allows SELECT only,
-- so these UPDATE grants permit locking but no row mutation by this identity.
GRANT SELECT,UPDATE ON unsubscribe_retention_candidate.controls,unsubscribe_retention_candidate.holds,private.communication_branded_owner_attempts TO retention_executor;
ALTER TABLE private.communication_branded_owner_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY retention_executor_read_tests ON private.communication_email_unsubscribe_tests FOR SELECT TO retention_executor USING(true);
CREATE POLICY retention_executor_delete_tests ON private.communication_email_unsubscribe_tests FOR DELETE TO retention_executor USING(true);
CREATE POLICY retention_executor_read_controls ON unsubscribe_retention_candidate.controls FOR SELECT TO retention_executor USING(true);
CREATE POLICY retention_executor_read_holds ON unsubscribe_retention_candidate.holds FOR SELECT TO retention_executor USING(true);
CREATE POLICY retention_executor_read_attempts ON private.communication_branded_owner_attempts FOR SELECT TO retention_executor USING(true);
-- Scoped, transactional owner handoff for a CREATEROLE non-superuser installer.
-- Candidate role names must be new; no existing membership is overwritten.
DO $$BEGIN EXECUTE format('GRANT retention_executor TO %I WITH INHERIT FALSE, SET TRUE',current_user);END$$;
GRANT CREATE ON SCHEMA retention_operator_api TO retention_executor;
ALTER FUNCTION retention_operator_api.preview_batch(integer) OWNER TO retention_executor;
ALTER FUNCTION retention_operator_api.run_batch(integer) OWNER TO retention_executor;
REVOKE CREATE ON SCHEMA retention_operator_api FROM retention_executor;
DO $$BEGIN EXECUTE format('GRANT retention_executor TO %I WITH INHERIT FALSE, SET FALSE',current_user);END$$;
-- FOR UPDATE row locking needs UPDATE privilege and a visible UPDATE policy.
-- WITH CHECK(false) prohibits writing a replacement row through that policy.
GRANT UPDATE ON private.communication_email_unsubscribe_tests TO retention_executor;
CREATE POLICY retention_executor_lock_tests ON private.communication_email_unsubscribe_tests FOR UPDATE TO retention_executor USING(true) WITH CHECK(false);

COMMIT;
