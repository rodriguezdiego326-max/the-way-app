-- Isolated synthetic adapter; no email worker, scheduler, token issuing or send behavior.
CREATE SCHEMA IF NOT EXISTS private;
create table private.communication_email_enrollments (
 profile_id uuid primary key references auth.users(id) on delete cascade,
 generation uuid not null default gen_random_uuid(),
 address_hash text not null check(length(address_hash)=64),
 enrolled_at timestamptz not null default clock_timestamp(),
 revoked_at timestamptz
);
create table private.communication_email_unsubscribe_tests (
 profile_id uuid primary key references auth.users(id) on delete cascade,
 token_hash text not null unique check(length(token_hash)=64),
 generation uuid not null,
 issued_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 used_at timestamptz
);
alter table private.communication_email_enrollments enable row level security;
alter table private.communication_email_unsubscribe_tests enable row level security;
revoke all on private.communication_email_enrollments,private.communication_email_unsubscribe_tests from public,anon,authenticated,service_role;

