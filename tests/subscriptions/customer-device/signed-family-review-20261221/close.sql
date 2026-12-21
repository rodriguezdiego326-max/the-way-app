begin;
do $$ begin
if exists(select from family_signed_qual_20261221.run where state<>'closed')
or exists(select from auth.users u join family_signed_qual_20261221.fixture f on u.id=f.account or u.email=f.email)
or exists(select from public.profiles p join family_signed_qual_20261221.fixture f on p.id=f.account)
or exists(select from auth.sessions s join family_signed_qual_20261221.fixture f on s.user_id=f.account)
or exists(select from auth.mfa_factors s join family_signed_qual_20261221.fixture f on s.user_id=f.account)
or exists(select from private.app_admins s join family_signed_qual_20261221.fixture f on s.profile_id=f.account)
or public.billing_release_enabled() is distinct from false
then raise exception 'cleanup_guard';end if;end $$;
drop table family_signed_qual_20261221.fixture;
drop table family_signed_qual_20261221.run;
drop schema family_signed_qual_20261221;
commit;
