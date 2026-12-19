// Operator-only rehearsal using the installed Staging export functions.
// Synthetic identities, real role checks. Never output export data or account IDs.
import {query as base} from './staging-ordered-trial.mjs';
import {calls,rehearsal,routes,checks} from './customer-closure/export-guard.mjs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const first='    -- First abort',after='    -- Measure the service';
for(const marker of [first,after,'    attempt int;'])assert.equal(base.split(marker).length,2);
const before=`
    perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'role','authenticated','exp',extract(epoch from now()+interval '20 minutes'),'session_id',gs)::text,true);
    set local role authenticated;
    ${calls(false)}
    community:=public.export_my_community_records_v1();
    billing:=public.export_my_billing_records_v1();
    if community->>'profile_id' is distinct from guest::text
      or billing->>'profile_id' is distinct from guest::text
      or community#>>'{scope_memberships,0,role}' is distinct from 'ADULT'
      or community#>>'{community_circles,0,name}' is distinct from 'Guest group'
      or jsonb_array_length(community->'community_circles') is distinct from 1
      or position(holder::text in (community||billing)::text)>0
      or not (billing->'billing_family_seats' @> '[{"state":"accepted","participant_role":"recipient"}]'::jsonb)
      or not (billing->'billing_daily_usage' @> jsonb_build_array(jsonb_build_object('day_utc',d,'feature','ask','used',6)))
      then raise exception 'recipient export before handoff'; end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'role','authenticated','exp',extract(epoch from now()+interval '20 minutes'),'session_id',hs)::text,true);
    begin
     perform public.export_my_billing_records_v1();
     raise exception 'foreign login read billing';
    exception when insufficient_privilege then null; end;
    begin
     perform public.export_my_community_records_v1();
     raise exception 'foreign login read community';
    exception when insufficient_privilege then null; end;
    reset role;
    report:=report||'{"before_export_scope":true,"foreign_session_blocked":true}';
`;
const verify=`
    perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'role','authenticated','exp',extract(epoch from now()+interval '20 minutes'),'session_id',gs2)::text,true);
    set local role authenticated;
    after_c:=public.export_my_community_records_v1();
    after_b:=public.export_my_billing_records_v1();
    if after_c#>>'{scope_memberships,0,role}' is distinct from 'OWNER'
       or after_c->'community_circles' is distinct from community->'community_circles'
       or after_b->'billing_daily_usage' is distinct from billing->'billing_daily_usage'
       or after_b->'billing_family_seats' @> '[{"state":"accepted"}]'::jsonb
       or position(holder::text in (after_c||after_b)::text)>0
       or position('Owner group' in after_c::text)>0
       then raise exception 'recipient export after handoff'; end if;
    after_survivor_c:=after_c; after_survivor_b:=after_b;
    report:=report||'{"survivor_scope":true,"survivor_usage":true,"other_circle_omitted":true}';
    perform set_config('request.jwt.claims',jsonb_build_object('sub',holder,'role','authenticated','exp',extract(epoch from now()+interval '20 minutes'),'session_id',hs)::text,true);
    begin
     after_c:=public.export_my_community_records_v1();
     report:=report||jsonb_build_object('pending_community','returned','former_circle_visible',
       coalesce(after_c->'community_circles' @> '[{"name":"Owner group"}]'::jsonb,false));
    exception when insufficient_privilege then
     report:=report||'{"pending_community":"denied"}'; end;
    begin
     after_b:=public.export_my_billing_records_v1();
     report:=report||jsonb_build_object('pending_billing','returned','old_usage_visible',
       coalesce(jsonb_array_length(after_b->'billing_daily_usage')>0,false));
    exception when insufficient_privilege then
     report:=report||'{"pending_billing":"denied"}'; end;
    ${routes.map((route,i)=>`begin
      perform ${route};
      report:=report||jsonb_build_object('returned_before_guard_${i}',true);
     exception when insufficient_privilege then
      report:=report||jsonb_build_object('returned_before_guard_${i}',false); end;`).join('\n')}
    reset role;
    -- Only in the exception subtransaction. Never commit a change to any
    -- function. Require the reviewed bodies and verify restoration below.
    ${rehearsal}
    -- The admission change must not prevent a first-time user from
    -- creating a profile. Never recreate the closing account.
    declare newcomer uuid:=gen_random_uuid(); new_login uuid:=gen_random_uuid();
    begin
      insert into auth.users(id) values(newcomer);
      insert into auth.sessions(id,user_id) values(new_login,newcomer);
      perform set_config('request.jwt.claims',jsonb_build_object('sub',newcomer,'role','authenticated',
        'exp',extract(epoch from now()+interval '20 minutes'),'session_id',new_login)::text,true);
      set local role authenticated;
      ${calls(true)}
      insert into public.profiles(id,display_name) values(newcomer,'Synthetic newcomer');
      ${calls(false)}
      reset role;
      report:=report||'{"new_profile_created":true,"no_profile_exports_denied":true,"six_new_login_exports":true}';
    end;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',holder,'role','authenticated',
      'exp',extract(epoch from now()+interval '20 minutes'),'session_id',hs)::text,true);
    set local role authenticated;
    ${calls(true)}
    reset role;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',guest,'role','authenticated',
      'exp',extract(epoch from now()+interval '20 minutes'),'session_id',gs2)::text,true);
    set local role authenticated;
    ${calls(false)}
    if public.export_my_community_records_v1() is distinct from after_survivor_c
     or public.export_my_billing_records_v1() is distinct from after_survivor_b
      then raise exception 'guard changed survivor export'; end if;
    reset role;
    report:=report||'{"six_pending_denied":true,"six_survivor_exports":true,"survivor_values_unchanged":true}';
`;
export const query=base.replace('    attempt int;','    attempt int; community jsonb; billing jsonb; after_c jsonb; after_b jsonb; after_survivor_b jsonb; after_survivor_c jsonb;')
 .replace(" perform set_config('solapath.staging_result'",m=>checks+m)
 .replace(first,()=>before+first).replace(after,()=>verify+after);
assert.ok(query.trim().endsWith('rollback;'));
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(query);
