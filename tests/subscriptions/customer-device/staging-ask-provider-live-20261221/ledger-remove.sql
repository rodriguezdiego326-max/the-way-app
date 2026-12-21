begin;
do $$ begin
if (select count(*) from ask_provider_qual_20261221.run)<>3 or exists(select 1 from ask_provider_qual_20261221.run where state<>'closed') or (select sum(used_calls) from ask_provider_qual_20261221.run)<>4 or (select sum(reserved_micros) from ask_provider_qual_20261221.run)<>48153 or (select count(*) from ask_provider_qual_20261221.slot where accepted and http_status=200)<>4 or exists(select 1 from auth.users u join ask_provider_qual_20261221.fixture f on f.account=u.id) or exists(select 1 from public.profiles u join ask_provider_qual_20261221.fixture f on f.account=u.id) or (select encode(sha256(convert_to(string_agg(id::text, ',' order by id::text),'UTF8')),'hex') from auth.users) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258' or (select encode(sha256(convert_to(string_agg(id::text, ',' order by id::text),'UTF8')),'hex') from public.profiles) <> 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258' or public.billing_release_enabled() is distinct from false then raise exception 'qualification_postflight_refused'; end if; end $$;
drop function ask_provider_qual_20261221.claim(uuid,text,uuid,uuid,text,integer);
drop function ask_provider_qual_20261221.fixture_ok(uuid,text,uuid,uuid);
drop table ask_provider_qual_20261221.slot;
drop table ask_provider_qual_20261221.fixture;
drop table ask_provider_qual_20261221.run;
drop schema ask_provider_qual_20261221;
commit;
