import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Called only inside the three-user disposable stack. Both arms roll back.
export function testSharedLinks(sql,A,C){
 const patch=readFileSync(new URL('./shared-links.sql',import.meta.url),'utf8');
 assert.equal((patch.match(/on delete set null not valid/g)||[]).length,5);
 for(const fixed of [false,true]){
  const rows=sql(`begin;set local lock_timeout='3s';set local search_path=public,extensions,pg_temp;
   ${fixed?patch:''}
   do $fixture$
   declare
    holder uuid:='${A}'; guest uuid:='${C}';
    sid uuid:=(select id from auth.sessions where user_id=holder limit 1);
    org uuid:=gen_random_uuid(); grp uuid:=gen_random_uuid();
    own uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid();
    t timestamptz:=now(); n integer; attempt int;
   begin
    insert into public.church_profiles(id,name,user_id,source) values(org,'Fixture',holder,'user_created');
    insert into public.church_groups(id,church_id,name,leader_profile_id) values(grp,org,'Shared',holder);
    insert into public.circles(id,name,owner_profile_id) values(own,'Owner group',holder),(peer,'Guest group',guest);
    insert into public.circle_members(circle_id,profile_id) values(own,guest);
    insert into public.circle_invitations(circle_id,invited_by_profile_id,accepted_by_profile_id,accepted_at)
     values(peer,guest,holder,t);
    insert into public.accountability_relationships(profile_id,partner_profile_id,opt_in) values(guest,holder,true);
    insert into public.encouragements(user_id,from_profile_id,to_profile_id,action_type) values(guest,guest,holder,'fixture');
    for attempt in 1..2 loop
     begin
      if public.delete_account_for_session_v1(holder,sid,'fixture',gen_random_uuid()) is not true
       then raise exception 'no active fixture session'; end if;
      if attempt=1 then raise exception using errcode='P7191',message='interrupt'; end if;
     exception when sqlstate 'P7191' then
      if sqlerrm<>'interrupt' or not exists(select from public.profiles where id=holder)
       or exists(select from account_closure.pending_auth where account_id=holder) then raise; end if;
     end;
     if attempt=2 and (exists(select from public.profiles where id=holder)
       or not exists(select from account_closure.pending_auth where account_id=holder))
       then raise exception 'wrong deletion outcome'; end if;
     if not exists(select from public.circle_members where circle_id=own and profile_id=guest)
       or not exists(select from public.circles where id=peer and owner_profile_id=guest)
       then raise exception 'peer membership changed'; end if;
     select count(*) into n from (
      select owner_profile_id as ref from public.circles where id=own
      union all select accepted_by_profile_id from public.circle_invitations
       where circle_id=peer and invited_by_profile_id=guest and accepted_at=t
      union all select leader_profile_id from public.church_groups where id=grp and church_id=org
      union all select partner_profile_id from public.accountability_relationships where profile_id=guest and opt_in
      union all select to_profile_id from public.encouragements
       where user_id=guest and from_profile_id=guest and action_type='fixture'
     ) links where ref is not distinct from case when attempt=2 and ${fixed} then null::uuid else holder end;
     if n<>5 then raise exception 'shared rows mismatch at attempt %, found %',attempt,n; end if;
    end loop;
    if ${fixed} then
     begin
      update public.circles set owner_profile_id=holder where id=own;
      raise exception 'reattached deleted owner';
     exception when foreign_key_violation then null;
     end;
    end if;
   end $fixture$;
   select count(*) from public.profiles;
   rollback;`);
  assert.equal(rows,'2');
  assert.equal(sql('select count(*) from public.profiles'),'3');
 }
 console.log('PASS shared closure A/B: 5 stale links reproduced, 0 with candidate, 5 peer records retained, interrupted erasure restored, stale owner refused');
}
