import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

// For disposable, transaction-local qualification only. Preserve both
// historical routines, including the capacity test and single-use lock.
const inputs=[
 ['preview_circle_invitation','20261109220041_build144_preview_reports_full_circles.sql','9b5bf9d33cce984ffac284e3d112528a4fa3ff37c9f00dfe012fb211f4314e7e'],
 ['accept_circle_invitation','20261109215925_build144_circle_connections.sql','00902b1d1a9947c0e213bf4ea71f58b01ebf1ebd9a803ae744244e40d9a24a5d']
];
export const routines=inputs.map(([name,file,digest])=>{
 const source=readFileSync(new URL('../../../../supabase/migrations/'+file,import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(source).digest('hex'),digest);
 const start=source.indexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');
 const end=source.indexOf('$$;',start);
 assert.ok(start>=0 && end>start);
 const original=source.slice(start,end+3);
 const marker='  IF EXISTS (\n    SELECT 1 FROM public.circle_members cm';
 assert.equal(original.split(marker).length,2);
 const check=`  IF NOT EXISTS (
    SELECT 1 FROM public.circle_members m
      JOIN public.profiles p ON p.id=m.profile_id
      JOIN auth.users u ON u.id=p.id
    WHERE m.circle_id=v_circle.id AND m.role='OWNER'
      AND m.profile_id=v_circle.owner_profile_id
      AND v_inv.invited_by_profile_id=m.profile_id
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      ${name.startsWith('accept')?'FOR SHARE OF m,p,u':''}
  ) THEN
    RETURN jsonb_build_object('status','invalid');
  END IF;
`;
 const readInvite='  SELECT * INTO v_inv FROM public.circle_invitations';
 assert.equal(original.split(readInvite).length,2);
 // Follow closure's order. Lock accounts before invitation and Circle
 // rows and re-read the invitation after a competing closure finishes.
 const lock=name.startsWith('accept')?`  PERFORM 1 FROM auth.users u
    WHERE u.id=v_uid OR u.id IN (
      SELECT i.invited_by_profile_id FROM public.circle_invitations i WHERE i.invite_code=v_code
    ) ORDER BY u.id FOR SHARE;
`:'';
 const active=`  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id=p.id
    WHERE p.id=v_uid AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until<=clock_timestamp())
      ${name.startsWith('accept')?'FOR KEY SHARE OF p':''}
  ) THEN RETURN jsonb_build_object('status','invalid'); END IF;
`;
 return original.replace(readInvite,()=>lock+active+readInvite).replace(marker,()=>check+marker)+`
 revoke all on function public.${name}(text) from public,anon,authenticated,service_role;
 grant execute on function public.${name}(text) to authenticated;`;
}).join('\n');

export function testInvitations(sql,A,B,C){
 const candidate=readFileSync(new URL('./shared-links.sql',import.meta.url),'utf8');
 const result=sql(`begin;set local lock_timeout='3s';set local search_path=public,extensions,pg_temp;
 ${candidate}
 ${routines}
 do $seed$
 declare c uuid:=gen_random_uuid(); d uuid:=gen_random_uuid(); e uuid:=gen_random_uuid();
 begin
  insert into public.circles(id,name,owner_profile_id) values(c,'Closed',null),(d,'No owner role','${A}'),(e,'Current','${A}');
  insert into public.circle_members(circle_id,profile_id,role)
   values(c,'${C}','MEMBER'),(d,'${A}','MEMBER'),(e,'${A}','OWNER');
  insert into public.circle_invitations(circle_id,invited_by_profile_id,invite_code)
   values(c,'${A}',repeat('1',24)),(d,'${A}',repeat('2',24)),(e,'${A}',repeat('3',24)),(e,'${C}',repeat('4',24));
 end $seed$;
 set local role authenticated;
 set local request.jwt.claim.sub='${B}';
 do $check$
 declare k text;
 begin
  foreach k in array array['1','2','4'] loop
   if public.preview_circle_invitation(repeat(k,24)) is distinct from '{"status":"invalid"}'::jsonb
     or public.accept_circle_invitation(repeat(k,24)) is distinct from '{"status":"invalid"}'::jsonb
     then raise exception 'ownerless or superseded invitation'; end if;
  end loop;
  if public.preview_circle_invitation(repeat('3',24))->>'status' is distinct from 'valid'
    then raise exception 'valid invitation unavailable'; end if;
  if public.accept_circle_invitation(repeat('3',24))->>'status' is distinct from 'joined'
    then raise exception 'valid invitation refused'; end if;
 end $check$;
 set local request.jwt.claim.sub='${C}';
 select public.accept_circle_invitation(repeat('3',24))->>'status';
 reset role;
 select count(*) filter (where accepted_at is not null),count(*) filter(where accepted_by_profile_id='${B}')
  from public.circle_invitations where invite_code in (repeat('1',24),repeat('2',24),repeat('3',24),repeat('4',24));
 select count(*) from public.circle_members m join public.circle_invitations i on i.circle_id=m.circle_id
 where i.invite_code=repeat('1',24) and m.profile_id='${C}' and m.role='MEMBER';
 rollback;`);
 assert.equal(result,'used\n1|1\n1');
 console.log('PASS circle invitations: ownerless, missing role and old inviter withheld, current owner joined once, peer retained');
}
