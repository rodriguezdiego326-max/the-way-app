-- Metadata only. Check separately from the 22 routine definitions.
begin read only;
set local search_path=pg_catalog;
with expected(rel,policy_name) as (values
 ('public.family_members'::regclass,'billing_family_new_child'),
 ('public.family_walks'::regclass,'billing_family_new_walk')
)
select (
 select count(*)=1 and count(*) filter(where
  t.tgrelid='public.family_account_memberships'::regclass
  and t.tgname='billing_retire_membership_seats' and t.tgenabled='O'
  and t.tgtype=25 and t.tgnargs=0 and t.tgqual is null and t.tgconstraint=0
  and t.tgoldtable is null and t.tgnewtable is null and cardinality(t.tgattr)=4
  and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
    where a.attrelid=t.tgrelid and a.attnum=any(t.tgattr) and not a.attisdropped)
   =array['family_profile_id','id','profile_id','role']
  and p.oid=to_regprocedure('billing_candidate.retire_membership_seats()')
  and p.prorettype='trigger'::regtype and p.prosecdef and p.provolatile='v'
  and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
  and p.prolang=(select oid from pg_language where lanname='plpgsql')
  and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='d43e793202ee0a072a50f36ce5fbb0e9791ce6df2aa1f3c6eec02af6c4cff27f'
  and not exists(select from unnest(array['anon','authenticated','service_role']) r
   where has_function_privilege(r,p.oid,'execute'))
 )=1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
 where not t.tgisinternal and t.tgrelid='public.family_account_memberships'::regclass
) as membership_trigger,
 (select count(*)=2 and bool_and(c.relrowsecurity and p.polcmd='a' and not p.polpermissive
    and p.polroles=array['authenticated'::regrole::oid]
    and pg_get_expr(p.polwithcheck,p.polrelid)='private.billing_can_create_family_content(family_profile_id)')
  from expected e join pg_policy p on p.polrelid=e.rel and p.polname=e.policy_name
  join pg_class c on c.oid=e.rel) as insert_policies,
 (select count(*)=2 and bool_and(p.proowner='postgres'::regrole and p.prosecdef
   and p.proconfig=array['search_path=""'] and l.lanname='plpgsql')
  from pg_proc p join pg_language l on l.oid=p.prolang
  where p.oid in (to_regprocedure('billing_candidate.accept_family_seat(uuid,uuid)'),
     to_regprocedure('private.billing_can_create_family_content(uuid)'))) as reviewed_owners,
 (select count(*) from billing_candidate.family_seats where state in ('pending','accepted')) as active_or_pending;
rollback;
