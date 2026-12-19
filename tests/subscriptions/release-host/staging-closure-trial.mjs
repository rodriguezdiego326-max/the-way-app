// Generate a Staging V2 rollback rehearsal. No customer RPC or live Auth deletion.
import {query as withdrawal} from './staging-withdrawal-trial.mjs';
import {deletionBody} from './deletion-catalog.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const end="  raise exception using errcode='P7142'";
assert.equal(withdrawal.split(end).length,2);
// Identity sequences are not transactional. Supply a negative test key to
// avoid consuming even a sequence value in the hosted audit table.
const audit="public.account_deletion_audit (event, app_version)\nVALUES ('account_deletion',";
assert.equal(deletionBody.split(audit).length,2);
const body=deletionBody.replace(audit,
 "public.account_deletion_audit (id,event,app_version) overriding system value\nVALUES (-363,'account_deletion',");
const check=`
  declare
    p_user_id constant uuid:=holder; p_app_version constant text:='staging-rollback';
    my_chat uuid:=gen_random_uuid(); their_chat uuid:=gen_random_uuid();
    org uuid:=gen_random_uuid(); group_key uuid:=gen_random_uuid();
    peer_circle uuid:=gen_random_uuid();
    own_circle uuid:=gen_random_uuid();
    attempt int;
  begin
    if obj_description('public.account_deletion_audit'::regclass,'pg_class') is distinct from 'SOLAPATH Staging V2 closure storage v1'
    or exists(select from public.account_deletion_audit)
    or not exists(select from auth.users where id=holder and email is null and exists(select from auth.sessions where user_id=holder and id=hs))
    or exists(select from pg_trigger where not tgisinternal and tgrelid in (
       select oid from pg_class where relnamespace='public'::regnamespace and relname<>'family_account_memberships'))
    then raise exception 'unexpected closure environment'; end if;
    insert into public.ask_conversations(id,user_id,title) values(my_chat,holder,'Fixture'),(their_chat,guest,'Survivor');
    insert into public.ask_messages(conversation_id,user_id,role,body) values(my_chat,holder,'user','Private'),(their_chat,guest,'user','Other');
    insert into public.memories(user_id,category,content) values(holder,'family','Private'),(guest,'family','Other');
    insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at)
      values(holder::text,'intelligence',7.123456,t),(guest::text,'intelligence',9.123456,t);
    insert into public.church_profiles(id,name,user_id,source) values(org,'Fixture',holder,'user_created');
    insert into public.church_groups(id,church_id,name,leader_profile_id) values(group_key,org,'Synthetic',holder);
    insert into public.church_live_translation_settings(church_id,created_by_profile_id,updated_by_profile_id)
      values(org,holder,guest);
    insert into public.circles(id,name,owner_profile_id) values(peer_circle,'Guest group',guest),(own_circle,'Owner group',holder);
    insert into public.circle_members(circle_id,profile_id) values(peer_circle,holder),(peer_circle,guest);
    insert into public.circle_invitations(circle_id,invited_by_profile_id,accepted_by_profile_id,accepted_at)
     values(peer_circle,guest,holder,t);
    insert into public.accountability_relationships(profile_id,partner_profile_id,opt_in)
     values(guest,holder,true),(holder,guest,true);
    insert into public.encouragements(user_id,from_profile_id,to_profile_id,action_type)
     values(guest,guest,holder,'fixture'),(holder,holder,guest,'fixture');
    insert into public.theological_concern_reports(user_id,query_id,concern_category) values(holder,'synthetic','other');
    insert into public.family_prayers(family_profile_id,title) values(house,'Shared');
    -- First abort after the data step, then run the identical body again.
    for attempt in 1..2 loop
     begin
      ${body}
      if attempt=1 then raise exception using errcode='P7143',message='forced interruption'; end if;
     exception when sqlstate 'P7143' then
      if sqlerrm<>'forced interruption' or not exists(select from public.ask_messages where user_id=holder)
       or not exists(select from public.family_profiles where id=house and profile_id=holder)
       or not exists(select from public.rate_limit_buckets where profile_id=holder and tokens=7.123456)
       or exists(select from public.account_deletion_audit) then raise; end if;
     end;
    end loop;
    if exists(select from public.profiles where id=holder)
      or exists(select from public.ask_conversations where user_id=holder)
      or exists(select from public.ask_messages where user_id=holder)
      or exists(select from public.memories where user_id=holder)
      or exists(select from public.rate_limit_buckets where profile_id=holder)
      or exists(select from public.theological_concern_reports where user_id=holder)
      or exists(select from public.circle_members where profile_id=holder)
      or not exists(select from public.account_deletion_audit where id=-363 and app_version=p_app_version)
    then raise exception 'private cleanup'; end if;
    if not exists(select from public.family_profiles where id=house and profile_id=guest)
      or not exists(select from public.family_account_memberships where id=gm and role='OWNER')
      or exists(select from billing_candidate.family_seats where family_id=house and state='accepted')
      or not exists(select from public.family_prayers where family_profile_id=house)
      or not exists(select from public.ask_messages where conversation_id=their_chat and user_id=guest)
      or not exists(select from public.memories where user_id=guest)
      or not exists(select from public.rate_limit_buckets where profile_id=guest and tokens=9.123456)
      or not exists(select from public.church_live_translation_settings where church_id=org and created_by_profile_id is null and updated_by_profile_id=guest)
      or not exists(select from public.church_profiles where id=org and user_id is null and source='released')
    then raise exception 'survivor continuity'; end if;
    a:=public.billing_session_ask_allowance(guest,gs,false);
    if a->>'tier' is distinct from 'free' or a->>'remaining' is distinct from '0'
      or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
      or public.billing_reserve_session_ask(guest,gs,false,false) is distinct from 'limit_reached'
      then raise exception 'handoff should not transfer access or reset usage'; end if;
    -- Measure the service-only database boundary during the Auth gap.
    -- No external provider is invoked. Both observations roll back.
    report:=report||jsonb_build_object('handoff_free_capped',true,
      'pending_auth_tier',public.billing_session_ask_allowance(holder,hs,false)->>'tier',
      'pending_auth_reservation',public.billing_reserve_session_ask(holder,hs,false,false));
    report:=report||jsonb_build_object('interrupted_then_retried',true,'handoff_and_shared_prayer',true,
     'private_data_cleared',true,'survivor_counter_and_history',true,'translation_attribution',true,
     'remaining_profile_links',jsonb_build_object(
      'owned_circle',exists(select from public.circles where id=own_circle and owner_profile_id=holder),
      'accepted_invite',exists(select from public.circle_invitations where circle_id=peer_circle and accepted_by_profile_id=holder),
      'partner',exists(select from public.accountability_relationships where profile_id=guest and partner_profile_id=holder),
      'recipient',exists(select from public.encouragements where user_id=guest and to_profile_id=holder),
      'group_leader',exists(select from public.church_groups where id=group_key and leader_profile_id=holder)));
  end;
`;
export const query=withdrawal.replace(end,()=>check+end)
 .replace(" then raise exception 'baseline not restored'",`  or exists(select from public.account_deletion_audit where id=-363)
  or exists(select from public.circles where owner_profile_id in (guest,holder))
  or exists(select from public.rate_limit_buckets where profile_id in (guest,holder))
 then raise exception 'baseline not restored'`);
assert.ok(query.trim().endsWith('rollback;'));
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(query);
