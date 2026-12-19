-- Storage only. The session-bound closure service remains a separate change.
-- Empty tables reconstructed from the pinned SOLAPATH deletion manifest.
-- Nothing in this change copies data, creates an RPC or enables client access.
do $storage$
declare
 prior text:=current_setting('search_path');
 prior_timeout text:=current_setting('lock_timeout');
 targets constant text[]:=array['account_deletion_audit','accountability_relationships','church_admin_claims','church_memberships','circle_check_ins','circle_invitations','circle_members','encouragements','group_discussions','prayer_acknowledgements','shared_prayers','shared_reflections','shared_scripture_studies','theological_concern_reports','church_groups','church_live_translation_settings'];
 target text;
begin
 perform set_config('search_path','pg_catalog,pg_temp',true);
 perform set_config('lock_timeout','2s',true);
 -- Staging V2 identity and closed billing controls
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'ledger alignment busy'; end if;
 lock table billing_candidate.purchase_binding_config,billing_candidate.grace_config,
  billing_candidate.feature_enforcement_config,billing_candidate.customer_sandbox_window,
  billing_candidate.refresh_jobs,billing_candidate.notification_inbox in share mode nowait;
 if billing_candidate.release_enabled() is not false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is not false
 or (select enabled from billing_candidate.grace_config where singleton) is not false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued'))
 then raise exception 'controls or queues not idle'; end if;
 if to_regprocedure('public.delete_account_data(uuid,text)') is not null
 or to_regnamespace('account_closure') is not null
 or obj_description('public.ai_usage_log'::regclass,'pg_class') is distinct from 'SOLAPATH Staging V2 Ask empty v1'
 or exists(select from pg_class where relnamespace='public'::regnamespace and relname=any(targets))
 or (select count(*) from pg_class where relnamespace='public'::regnamespace and relname in
 ('profiles','circles','church_profiles','ai_usage_log','ask_messages','rate_limit_buckets') and relrowsecurity and relkind='r')<>6
 then raise exception 'unexpected dependency baseline'; end if;
 -- New relations only
CREATE TABLE public.theological_concern_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  query_id TEXT NOT NULL,
  concern_category TEXT NOT NULL,  -- 'misused_scripture', 'incorrect_theology', 'misrepresented_reformed', 'misrepresented_other_view', 'fake_citation', 'unsafe_pastoral', 'other'
  concern_detail TEXT,
  response_snapshot JSONB,
  user_id UUID REFERENCES auth.users(id),
  status TEXT DEFAULT 'open',  -- 'open', 'reviewed', 'resolved', 'dismissed'
  reviewer_notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE public.circle_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL,
  role text NOT NULL DEFAULT 'MEMBER',
  joined_at timestamptz DEFAULT now(),
  UNIQUE(circle_id, profile_id)
);
CREATE TABLE public.circle_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  invited_by_profile_id uuid NOT NULL,
  invite_code text UNIQUE NOT NULL DEFAULT encode(extensions.gen_random_bytes(12), 'hex'),
  expires_at timestamptz,
  revoked_at timestamptz,
  accepted_at timestamptz,
  accepted_by_profile_id uuid,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.shared_prayers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  related_scripture text,
  status text NOT NULL DEFAULT 'PRAYING',
  profile_id uuid NOT NULL,
  circle_id uuid REFERENCES public.circles(id) ON DELETE CASCADE,
  visibility text NOT NULL DEFAULT 'private',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.prayer_acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shared_prayer_id uuid NOT NULL REFERENCES public.shared_prayers(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL,
  created_at timestamptz DEFAULT now(),
  UNIQUE(shared_prayer_id, profile_id)
);
CREATE TABLE public.shared_scripture_studies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES public.circles(id) ON DELETE CASCADE,
  passage_reference text NOT NULL,
  reading_objective text,
  observe_prompt text,
  understand_prompt text,
  discuss_prompt text,
  apply_prompt text,
  prayer_prompt text,
  go_deeper_prompt text,
  assigned_by_profile_id uuid NOT NULL,
  meeting_date timestamptz,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.shared_reflections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  circle_id uuid REFERENCES public.circles(id) ON DELETE CASCADE,
  scripture_study_id uuid REFERENCES public.shared_scripture_studies(id) ON DELETE CASCADE,
  body text NOT NULL,
  visibility text NOT NULL DEFAULT 'private',
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.circle_check_ins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  circle_id uuid REFERENCES public.circles(id) ON DELETE CASCADE,
  state text NOT NULL,
  note text,
  visibility text NOT NULL DEFAULT 'private',
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.encouragements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_profile_id uuid NOT NULL,
  to_profile_id uuid NOT NULL,
  circle_id uuid REFERENCES public.circles(id) ON DELETE CASCADE,
  action_type text NOT NULL,
  message text,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.accountability_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  partner_profile_id uuid,
  circle_id uuid REFERENCES public.circles(id) ON DELETE CASCADE,
  areas text[] NOT NULL DEFAULT '{}',
  opt_in boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.church_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  church_id uuid NOT NULL REFERENCES public.church_profiles(id) ON DELETE CASCADE,
  personal_role text NOT NULL DEFAULT 'Regular Attender',
  verified_church_role text,
  created_at timestamptz DEFAULT now(),
  UNIQUE(profile_id, church_id)
);
CREATE TABLE public.church_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id uuid NOT NULL REFERENCES public.church_profiles(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  meeting_day text,
  leader_profile_id uuid,
  created_at timestamptz DEFAULT now()
);
CREATE TABLE public.group_discussions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.church_groups(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL,
  topic text NOT NULL,
  body text NOT NULL,
  is_ai_summary boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);
ALTER TABLE public.shared_scripture_studies ADD COLUMN user_id uuid;
ALTER TABLE public.shared_scripture_studies ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.shared_scripture_studies ADD CONSTRAINT shared_scripture_studies_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.group_discussions ADD COLUMN user_id uuid;
ALTER TABLE public.group_discussions ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.group_discussions ADD CONSTRAINT group_discussions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.encouragements ADD COLUMN user_id uuid;
ALTER TABLE public.encouragements ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.encouragements ADD CONSTRAINT encouragements_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.prayer_acknowledgements ADD COLUMN user_id uuid;
ALTER TABLE public.prayer_acknowledgements ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.prayer_acknowledgements ADD CONSTRAINT prayer_acknowledgements_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.circle_check_ins ADD COLUMN user_id uuid;
ALTER TABLE public.circle_check_ins ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.circle_check_ins ADD CONSTRAINT circle_check_ins_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.shared_scripture_studies ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.group_discussions ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.encouragements ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.prayer_acknowledgements ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE public.circle_check_ins ALTER COLUMN user_id SET DEFAULT auth.uid();

CREATE TABLE public.account_deletion_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event text NOT NULL DEFAULT 'account_deletion',
  occurred_at timestamptz NOT NULL DEFAULT now(),
  app_version text NOT NULL DEFAULT 'unknown'
);
ALTER TABLE public.church_memberships
      ADD CONSTRAINT church_memberships_personal_role_check
      CHECK (personal_role IN ('Member', 'Regular Attender', 'Visitor', 'Pastor', 'Elder', 'Deacon', 'Ministry Leader', 'Other'))
      NOT VALID;
CREATE TABLE public.church_admin_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  church_id uuid NOT NULL REFERENCES public.church_profiles(id) ON DELETE CASCADE,
  requested_role text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX church_admin_claims_one_pending
  ON public.church_admin_claims (profile_id, church_id) WHERE status = 'pending';
ALTER TABLE public.encouragements
  ADD COLUMN scripture_reference text NULL;
ALTER TABLE public.encouragements
      ADD CONSTRAINT encouragements_scripture_reference_length
      CHECK (scripture_reference IS NULL OR char_length(btrim(scripture_reference)) BETWEEN 1 AND 100);
ALTER TABLE public.church_admin_claims
    ADD CONSTRAINT church_admin_claims_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn', 'revoked'));
ALTER TABLE public.church_admin_claims
  ADD COLUMN evidence_staff_url text,
  ADD COLUMN evidence_church_contact text,
  ADD COLUMN pastor_verification_status text NOT NULL DEFAULT 'not_required',
  ADD COLUMN pastor_verification_checks text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN pastor_verification_note text,
  ADD COLUMN pastor_verified_at timestamptz,
  ADD COLUMN pastor_verified_by_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.church_admin_claims
    ADD CONSTRAINT church_admin_claims_pastor_verification_status_check
    CHECK (pastor_verification_status IN ('not_required','pending','verified','failed'));
CREATE TABLE public.church_live_translation_settings (
  church_id uuid primary key references public.church_profiles(id) on delete cascade,
  enabled boolean not null default false,
  input_type text not null default 'rtmp'
    check (input_type in ('rtmp','whip')),
  source_language text not null default 'en'
    check (source_language in ('en','es')),
  target_language text not null default 'es'
    check (target_language in ('en','es')),
  provider_status text not null default 'not_connected'
    check (provider_status in ('not_connected','provisioning','ready','live','offline','error')),
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  updated_by_profile_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source_language <> target_language)
);
ALTER TABLE public.church_memberships ADD COLUMN membership_status text NOT NULL DEFAULT 'visitor'
  CHECK (membership_status IN ('visitor','member'));
ALTER TABLE public.church_memberships ALTER COLUMN personal_role SET DEFAULT 'Visitor';
ALTER TABLE public.church_memberships ADD CONSTRAINT church_memberships_verified_church_role_check
 CHECK (verified_church_role IS NULL OR verified_church_role IN ('PASTOR','CHURCH_ADMIN','ELDER','DEACON','LEADER'));
ALTER TABLE public.church_admin_claims ADD CONSTRAINT church_admin_claims_requested_role_check
 CHECK (requested_role IN ('PASTOR','CHURCH_ADMIN','ELDER','DEACON','LEADER'));
ALTER TABLE public.account_deletion_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accountability_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_admin_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_live_translation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.church_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circle_check_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circle_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circle_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.encouragements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_discussions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prayer_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_prayers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_reflections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_scripture_studies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.theological_concern_reports ENABLE ROW LEVEL SECURITY;

revoke all on table public.account_deletion_audit,public.accountability_relationships,public.church_admin_claims,public.church_memberships,public.circle_check_ins,public.circle_invitations,public.circle_members,public.encouragements,public.group_discussions,public.prayer_acknowledgements,public.shared_prayers,public.shared_reflections,public.shared_scripture_studies,public.theological_concern_reports,public.church_groups,public.church_live_translation_settings from public,anon,authenticated,service_role;
revoke all on sequence public.account_deletion_audit_id_seq from public,anon,authenticated,service_role;
alter table public.church_memberships validate constraint church_memberships_personal_role_check;
 foreach target in array targets loop
  execute format('comment on table public.%I is %L',target,'SOLAPATH Staging V2 closure storage v1');
  if not exists(select from pg_class c where c.relnamespace='public'::regnamespace and c.relname=target
    and c.relkind='r' and c.relrowsecurity and c.relowner='postgres'::regrole
    and not exists(select from pg_policy where polrelid=c.oid)
    and not exists(select from pg_constraint where conrelid=c.oid and not convalidated)
    and not exists(select from unnest(array['anon','authenticated','service_role']) r where
       has_table_privilege(r,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRIGGER,TRUNCATE,REFERENCES')
       or has_any_column_privilege(r,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
   then raise exception 'unexpected relation or grants %',target; end if;
 end loop;
 if exists(select from unnest(array['anon','authenticated','service_role']) r where
    has_sequence_privilege(r,'public.account_deletion_audit_id_seq','SELECT,UPDATE,USAGE'))
 then raise exception 'unexpected audit sequence access'; end if;
 perform set_config('search_path',prior,true);
 perform set_config('lock_timeout',prior_timeout,true);
end;
$storage$;
