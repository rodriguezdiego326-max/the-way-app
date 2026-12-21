begin;
do $$ begin
if (select count(*) from ask_metered_qual_20261221.run where state='closed' and used_calls=4 and reserved_micros=90710)<>1
or (select count(*) from ask_metered_qual_20261221.slot where accepted and claimed_at is not null and reserved_at<=claimed_at)<>4
or (select count(*) from ask_metered_qual_20261221.fixture)<>2
or exists(select from auth.users u join ask_metered_qual_20261221.fixture f on u.id=f.account or u.email=f.email)
or exists(select from public.profiles p join ask_metered_qual_20261221.fixture f on p.id=f.account)
or exists(select from auth.sessions s join ask_metered_qual_20261221.fixture f on s.user_id=f.account)
or exists(select from billing_candidate.daily_usage d join ask_metered_qual_20261221.fixture f on d.account_id=f.account)
or public.billing_release_enabled() is distinct from false
then raise exception 'cleanup_guard';end if;end $$;
drop function ask_metered_qual_20261221.claim(uuid,text,uuid,uuid,text,integer);
drop function ask_metered_qual_20261221.fixture_ok(uuid,text,uuid,uuid);
drop table ask_metered_qual_20261221.slot;
drop table ask_metered_qual_20261221.fixture;
drop table ask_metered_qual_20261221.run;
drop schema ask_metered_qual_20261221;
commit;
