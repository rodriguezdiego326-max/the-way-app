import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// In the disposable combined test only. Keep the proposed links active
// through the real export calls, failed closure, retry and Auth deletion.
export async function seedSharedExport({sql,extended,A,B,C}){
 const own=randomUUID(),peer=randomUUID(),invite=randomUUID(),org=randomUUID(),group=randomUUID();
 const former='Former circle '+own,survivor='Survivor circle '+peer;
 const guard=readFileSync(new URL('shared-links.sql',import.meta.url),'utf8');
 sql(`begin;
 ${guard}
 insert into public.circles(id,name,owner_profile_id) values
   ('${own}','${former}','${A}'),('${peer}','${survivor}','${C}');
 insert into public.circle_members(circle_id,profile_id,role) values
   ('${own}','${C}','MEMBER'),('${own}','${A}','OWNER'),('${peer}','${C}','OWNER');
 insert into public.circle_invitations(id,circle_id,invited_by_profile_id,accepted_by_profile_id,accepted_at)
   values('${invite}','${peer}','${C}','${A}',now());
 insert into public.church_profiles(id,name,user_id,source) values('${org}','Archive','${A}','user_created');
 insert into public.church_groups(id,church_id,name,leader_profile_id) values('${group}','${org}','Shared','${A}');
 insert into public.encouragements(user_id,from_profile_id,to_profile_id,action_type) values('${C}','${C}','${A}','fixture');
 insert into public.accountability_relationships(profile_id,partner_profile_id,opt_in) values('${C}','${A}',true);
 commit;`);
 const before=await extended('C');
 const names=report=>Array.from(report.community_circles,r=>r.name);
 const absent=(report,items)=>{
  const raw=JSON.stringify(report);
  for(const marker of items)assert.equal(raw.includes(marker),false,'unexpected shared export field');
 };
 assert.ok(names(before).includes(survivor));
 absent(before,[former,invite,group]);
 const owner=await extended('A');
 assert.ok(names(owner).includes(former));
 absent(owner,[survivor,invite,group]);
 absent(await extended('B'),[survivor,former,invite,group]);
 const check=async removed=>{
  const cmp=removed?'is null':"='"+A+"'";
  assert.equal(sql(`select
   exists(select from public.circles where id='${own}' and owner_profile_id ${cmp}),
   exists(select from public.circle_invitations where id='${invite}' and accepted_at is not null and accepted_by_profile_id ${cmp}),
   exists(select from public.church_groups where id='${group}' and leader_profile_id ${cmp}),
   exists(select from public.encouragements where from_profile_id='${C}' and action_type='fixture' and to_profile_id ${cmp}),
   exists(select from public.accountability_relationships where profile_id='${C}' and partner_profile_id ${cmp}),
   exists(select from public.circle_members where circle_id='${own}' and profile_id='${C}' and role='MEMBER')`),'t|t|t|t|t|t');
  const current=await extended('C');
  assert.deepEqual(current.community_circles,before.community_circles);
  absent(current,[former,invite,group,...(removed?[A]:[])]);
  assert.deepEqual(current.billing_daily_usage,before.billing_daily_usage);
  assert.deepEqual(current.ask_messages,before.ask_messages);
  if(removed){
   assert.deepEqual(current.billing_family_seats,[]);
   console.log('PASS survivor export retains its Circle, private chat and spend, omits the former owner, unowned Circle and five detached links');
  }else{
   assert.deepEqual(current.billing_family_seats,before.billing_family_seats);
   assert.ok(names(await extended('A')).includes(former));
   console.log('PASS failed closure preserved both Circle exports, accepted invitation and billing seat');
  }
 };
 return check;
}
