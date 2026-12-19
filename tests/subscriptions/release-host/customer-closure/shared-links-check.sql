begin read only;set local statement_timeout='5s';set local search_path=pg_catalog;
select 'circles' as relation, count(*) as missing_profiles from public.circles r where r.owner_profile_id is not null and not exists(select from public.profiles p where p.id=r.owner_profile_id)
union all
select 'circle_invitations' as relation, count(*) as missing_profiles from public.circle_invitations r where r.accepted_by_profile_id is not null and not exists(select from public.profiles p where p.id=r.accepted_by_profile_id)
union all
select 'church_groups' as relation, count(*) as missing_profiles from public.church_groups r where r.leader_profile_id is not null and not exists(select from public.profiles p where p.id=r.leader_profile_id)
union all
select 'accountability_relationships' as relation, count(*) as missing_profiles from public.accountability_relationships r where r.partner_profile_id is not null and not exists(select from public.profiles p where p.id=r.partner_profile_id)
union all
select 'encouragements' as relation, count(*) as missing_profiles from public.encouragements r where r.to_profile_id is not null and not exists(select from public.profiles p where p.id=r.to_profile_id);

select count(*) as missing_owners, count(distinct c.owner_profile_id) as distinct_profiles,
 count(*) filter (where exists(select from auth.users u where u.id=c.owner_profile_id)) as with_login,
 count(*) filter (where exists(select from public.circle_members m where m.circle_id=c.id)) as with_members,
 count(*) filter (where exists(select from public.circle_members m join public.profiles p on p.id=m.profile_id where m.circle_id=c.id and upper(m.role::text)='OWNER')) as with_owner_role,
 count(*) filter (where exists(select from public.circle_invitations i where i.circle_id=c.id)) as with_invitation_history,
 count(*) filter (where exists(select from public.circle_invitations i where i.circle_id=c.id and i.accepted_at is null and i.revoked_at is null and (i.expires_at is null or i.expires_at>now()))) as with_open_invitation
from public.circles c where c.owner_profile_id is not null and not exists(select from public.profiles p where p.id=c.owner_profile_id);
rollback;
