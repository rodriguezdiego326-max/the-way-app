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
 then raise exception 'signed_family_preflight'; end if;
end $$;

create schema family_signed_qual_20261221;
revoke all on schema family_signed_qual_20261221 from public,anon,authenticated,service_role;
create table family_signed_qual_20261221.run(
 run_id uuid primary key,auth_binding text not null check(auth_binding ~ '^[a-f0-9]{64}$'),marker text not null unique, opens_at timestamptz not null,expires_at timestamptz not null,state text not null check(state in ('armed','preparing','active','closed')),
 check(expires_at>opens_at and expires_at<=opens_at+interval '20 min')
);
create table family_signed_qual_20261221.fixture(
 run_id uuid not null references family_signed_qual_20261221.run, label text not null check(label in ('owner','adult','reviewer')),email text unique not null check(email like '%@example.invalid'),account uuid unique,session uuid unique,created_at timestamptz,primary key(run_id,label)
);
alter table family_signed_qual_20261221.run enable row level security;
alter table family_signed_qual_20261221.fixture enable row level security;
revoke all on all tables in schema family_signed_qual_20261221 from public,anon,authenticated,service_role;
commit;
