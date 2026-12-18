import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildBootstrap,sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

// Auth identities and claims remain synthetic. Load the reviewed V2 authorization
// statements instead of imitating both owner and MFA failures with one error.
const foundation = buildBootstrap().sql;
const ownerSql = [
  'app_admins_table','app_admins_revoke','get_app_admin_role_function',
  'get_app_admin_role_revoke','get_app_admin_role_grant','require_app_owner_current_aal2',
  'require_app_owner_revoke','app_admins_rls',
].map(label => {
  const parts = foundation.split(' :: ' + label + '\n');
  assert.equal(parts.length,2,label);
  return sqlStatements(parts[1])[0].text;
}).join('\n');
export async function installReleaseFixture(exec,{localSupabase=false}={}){
 if(!localSupabase)await exec(`create role anon;create role authenticated;create role service_role;
create schema auth;create schema private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
grant usage on schema auth,private to authenticated;
create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid references auth.users,not_after timestamptz);
`);
 else await exec('create schema if not exists private;grant usage on schema private to authenticated;');
 await exec(`create table public.profiles(id uuid primary key references auth.users);
create table public.family_account_memberships(id uuid primary key,family_profile_id uuid not null,profile_id uuid not null unique references public.profiles,role text not null check(role in ('OWNER','ADULT')),unique(family_profile_id,profile_id));
create function private.is_family_account_member(p_family uuid) returns boolean language sql stable security definer as $$ select exists(select 1 from public.family_account_memberships m where m.family_profile_id=p_family and m.profile_id=auth.uid()) $$;
${ownerSql}
create table public.family_members(id uuid primary key,family_profile_id uuid not null);
create table public.family_walks(id uuid primary key,family_profile_id uuid not null);
alter table public.family_members enable row level security;
alter table public.family_walks enable row level security;
grant select,insert,update,delete on public.family_members,public.family_walks to authenticated;
create policy fixture_members on public.family_members for all to authenticated using(private.is_family_account_member(family_profile_id)) with check(private.is_family_account_member(family_profile_id));
create policy fixture_walks on public.family_walks for all to authenticated using(private.is_family_account_member(family_profile_id)) with check(private.is_family_account_member(family_profile_id));
`);
for(const p of ['entitlement-storage.sql','notification-inbox.sql','reconciliation-commit.sql','entitlement-refresh-planning.sql','entitlement-refresh-queue.sql','billing-grace-ledger.sql','purchase-ownership-binding.sql','authenticated-subscription-api.sql','release-host/session.sql','release-host/family-memberships.sql','release-host/notification-worker-controls.sql','release-host/production-worker-rpc.sql','release-host/usage-family-api.sql','release-host/feature-adult-review.sql'])await exec(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
}
