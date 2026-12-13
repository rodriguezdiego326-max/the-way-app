-- OFFLINE adapter only. auth/profile scaffolding is synthetic, not hosted Auth.
DROP TABLE private.communication_branded_owner_attempts;
DROP FUNCTION private.communication_email_address_hash(text);
DROP FUNCTION private.communication_email_eligible(uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
ALTER TABLE auth.users ADD COLUMN email text,ADD COLUMN deleted_at timestamptz,ADD COLUMN is_anonymous boolean DEFAULT false,ADD COLUMN banned_until timestamptz,ADD COLUMN email_confirmed_at timestamptz;
CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users(id),onboarding_completed boolean,app_language text);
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
