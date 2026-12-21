-- Temporary private Staging-only durable ledger. Install only after authorization,
-- exact host readback, and absence of old artifacts. No user data is stored here;
-- only newly-created synthetic IDs, scope metadata, and provider usage counts.
begin;
do $$
begin
 if public.billing_release_enabled() is distinct from false
 or exists(select 1 from billing_candidate.purchase_binding_config where enabled is distinct from false)
 or exists(select 1 from billing_candidate.feature_enforcement_config where enabled is distinct from false)
 or exists(select 1 from billing_candidate.grace_config where enabled is distinct from false)
 or exists(select 1 from billing_candidate.customer_sandbox_window)
 or (select count(*) from auth.users) <> 4
 or (select count(*) from public.profiles) <> 4
 or (select encode(sha256(convert_to(string_agg(id::text, ',' order by id::text),'UTF8')),'hex') from auth.users) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 or (select encode(sha256(convert_to(string_agg(id::text, ',' order by id::text),'UTF8')),'hex') from public.profiles) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 or (select count(*) from billing_candidate.daily_usage)<>1007
 or (select encode(sha256(convert_to(string_agg(to_jsonb(d)::text,',' order by account_id,day_utc,feature),'UTF8')),'hex') from billing_candidate.daily_usage d) <> '4ea8154ab649d20156c82f1cb2b4453046f0179d694f1c82eec617b65a1c9fe6'
 or exists(select 1 from public.library_sources) or exists(select 1 from public.source_chunks)
 then raise exception 'ask_provider_preflight'; end if;
end $$;
create schema ask_metered_qual_20261221;
revoke all on schema ask_metered_qual_20261221 from public,anon,authenticated,service_role;
create table ask_metered_qual_20261221.run (
 run_id uuid primary key, auth_binding text not null check(auth_binding ~ '^[0-9a-f]{64}$'),
 marker text not null unique, opens_at timestamptz not null, expires_at timestamptz not null,
 state text not null default 'armed' check(state in ('armed','preparing','active','closed')),
 used_calls integer not null default 0 check(used_calls between 0 and 4),
 reserved_micros integer not null default 0 check(reserved_micros between 0 and 250000),
 check(expires_at>opens_at and expires_at<=opens_at+interval '30 min')
);
create table ask_metered_qual_20261221.fixture (
 run_id uuid not null references ask_metered_qual_20261221.run(run_id),
 lang text not null check(lang in ('English','Spanish')),
 email text not null unique check(email like '%@example.invalid'),
 account uuid unique, session uuid unique, created_at timestamptz,
 primary key(run_id,lang),
 check((account is null and created_at is null and session is null) or (account is not null and created_at is not null))
);
create table ask_metered_qual_20261221.slot (
 run_id uuid not null references ask_metered_qual_20261221.run(run_id),
 slot text not null check(slot in ('en-initial','en-follow-up','es-initial','es-follow-up')),
 lang text not null check(lang in ('English','Spanish')),
 sha text not null check(sha ~ '^[0-9a-f]{64}$'),
 body_bytes integer not null check(body_bytes between 1 and 64000),
 cost integer not null check(cost between 1 and 40000),
 reserved_at timestamptz,
 reserved_day date,
 usage_after integer check(usage_after between 1 and 2),
 claimed_at timestamptz,
 http_status integer check(http_status between 100 and 599),
 prompt_tokens integer check(prompt_tokens between 0 and 65024),
 completion_tokens integer check(completion_tokens between 0 and 2000),
 accepted boolean,
 primary key(run_id,slot), unique(run_id,sha),
 foreign key(run_id,lang) references ask_metered_qual_20261221.fixture(run_id,lang)
);
alter table ask_metered_qual_20261221.run enable row level security;
alter table ask_metered_qual_20261221.fixture enable row level security;
alter table ask_metered_qual_20261221.slot enable row level security;
revoke all on all tables in schema ask_metered_qual_20261221 from public,anon,authenticated,service_role;
create function ask_metered_qual_20261221.fixture_ok(p_run uuid,p_lang text,p_account uuid,p_session uuid)
 returns boolean language sql security invoker set search_path='' as $$
 select exists(
 select 1 from ask_metered_qual_20261221.run r
 join ask_metered_qual_20261221.fixture f using(run_id)
 join auth.users u on u.id=f.account and u.email=f.email and u.created_at=f.created_at
 join public.profiles p on p.id=f.account
 where r.run_id=p_run and r.state='active' and clock_timestamp()<r.expires_at
 and f.lang=p_lang and f.account=p_account and f.session=p_session
 and u.raw_app_meta_data->>'solapath_fixture'=r.marker
 and p.ai_processing_consent is true and p.ai_processing_consent_version='2026-11-05-v1'
 and p.memory_enabled is true and p.app_language=case when f.lang='English' then 'en' else 'es' end and public.billing_check_active_session(p_account,p_session) is true
 and public.billing_release_enabled() is false
 and not exists(select 1 from billing_candidate.purchase_binding_config where enabled is distinct from false)
 and not exists(select 1 from billing_candidate.feature_enforcement_config where enabled is distinct from false)
 and not exists(select 1 from billing_candidate.grace_config where enabled is distinct from false)
 and not exists(select 1 from billing_candidate.customer_sandbox_window)
 and not exists(select 1 from public.library_sources)
 and not exists(select 1 from public.source_chunks)
 )
$$;
create function ask_metered_qual_20261221.claim(p_run uuid,p_slot text,p_account uuid,p_session uuid,p_sha text,p_bytes integer)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare r ask_metered_qual_20261221.run%rowtype; s ask_metered_qual_20261221.slot%rowtype;
begin
 select * into r from ask_metered_qual_20261221.run where run_id=p_run for update;
 if not found or r.state<>'active' or clock_timestamp()<r.opens_at or clock_timestamp()>=r.expires_at or r.used_calls>=4 then return false; end if;
 select * into s from ask_metered_qual_20261221.slot where run_id=p_run and slot=p_slot for update;
 if not found or s.claimed_at is not null or s.reserved_at is null or s.reserved_day is distinct from (clock_timestamp() at time zone 'UTC')::date or s.usage_after is null or s.sha is distinct from p_sha or s.body_bytes is distinct from p_bytes or r.reserved_micros+s.cost>250000 then return false; end if;
 if ask_metered_qual_20261221.fixture_ok(p_run,s.lang,p_account,p_session) is distinct from true then return false; end if;
 if not exists(select from billing_candidate.daily_usage d where d.account_id=p_account and d.day_utc=s.reserved_day and d.feature='ask' and d.used=s.usage_after) then return false; end if;
 if clock_timestamp()>=r.expires_at then return false; end if;
 update ask_metered_qual_20261221.slot set claimed_at=clock_timestamp() where run_id=p_run and slot=p_slot;
 update ask_metered_qual_20261221.run set used_calls=used_calls+1,reserved_micros=reserved_micros+s.cost where run_id=p_run;
 return true;
end $$;
revoke all on all functions in schema ask_metered_qual_20261221 from public,anon,authenticated,service_role;
commit;
