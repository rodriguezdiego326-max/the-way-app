-- Synthetic integration checks. Caller must already have started a local
-- transaction and installed direct-library-rights.sql on the disposable stack.
insert into public.library_sources(id,source_type,authority_level,title,verified,content_status,public_domain,copyright_status,license_type)
values
 ('f0000000-0000-4000-8000-000000000201','scripture',1,'Synthetic cleared source',true,'verified',true,'public_domain','biblical_text'),
 ('f0000000-0000-4000-8000-000000000202','scripture',1,'Synthetic pending source',true,'verified',false,'pending_review',null);
insert into public.source_chunks(id,source_id,chunk_index,text,verified)
values
 ('f0000000-0000-4000-8000-000000000203','f0000000-0000-4000-8000-000000000201',0,'Synthetic cleared chunk',true),
 ('f0000000-0000-4000-8000-000000000204','f0000000-0000-4000-8000-000000000202',0,'Synthetic pending chunk',true);
do $$
begin
 if exists(select 1 from billing_candidate.library_rights_config where enabled) then raise exception 'commercial library unexpectedly enabled'; end if;
 if exists(select 1 from billing_candidate.library_read_clearances) then raise exception 'unexpected real clearance'; end if;
 if has_table_privilege('authenticated','billing_candidate.library_read_clearances','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon','billing_candidate.library_read_clearances','SELECT,INSERT,UPDATE,DELETE') then raise exception 'client can access clearance register'; end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f0000000-0000-4000-8000-000000000205","role":"authenticated"}',true);
do $$
begin
 if (select count(*) from public.library_sources where id in ('f0000000-0000-4000-8000-000000000201','f0000000-0000-4000-8000-000000000202'))<>2 then raise exception 'disabled gate altered existing source reads'; end if;
end $$;
reset role;
update billing_candidate.library_rights_config set enabled=true where singleton;
set local role authenticated;
do $$
begin
 if exists(select 1 from public.library_sources where id in ('f0000000-0000-4000-8000-000000000201','f0000000-0000-4000-8000-000000000202')) then raise exception 'empty allowlist exposed source'; end if;
 if exists(select 1 from public.source_chunks where id in ('f0000000-0000-4000-8000-000000000203','f0000000-0000-4000-8000-000000000204')) then raise exception 'empty allowlist exposed chunk'; end if;
end $$;
reset role;
insert into billing_candidate.library_read_clearances
select 'source',s.id,encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex'),'synthetic test only',true,statement_timestamp()+interval '1 day'
from public.library_sources s where id='f0000000-0000-4000-8000-000000000201';
insert into billing_candidate.library_read_clearances
select 'chunk',c.id,encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex'),'synthetic test only',true,statement_timestamp()+interval '1 day'
from public.source_chunks c where id in ('f0000000-0000-4000-8000-000000000203','f0000000-0000-4000-8000-000000000204');
set local role authenticated;
do $$
begin
 if (select count(*) from public.library_sources where id='f0000000-0000-4000-8000-000000000201')<>1 then raise exception 'approved source unavailable'; end if;
 if (select count(*) from public.source_chunks where id='f0000000-0000-4000-8000-000000000203')<>1 then raise exception 'approved chunk unavailable'; end if;
 if exists(select 1 from public.source_chunks where id='f0000000-0000-4000-8000-000000000204') then raise exception 'uncleared parent bypass'; end if;
end $$;
reset role;
update public.source_chunks set text='Synthetic changed chunk' where id='f0000000-0000-4000-8000-000000000203';
set local role authenticated;
do $$
begin
 if (select count(*) from public.library_sources where id='f0000000-0000-4000-8000-000000000201')<>1 then raise exception 'parent approval unexpectedly lost'; end if;
 if exists(select 1 from public.source_chunks where id='f0000000-0000-4000-8000-000000000203') then raise exception 'changed chunk exposed despite unchanged parent'; end if;
end $$;
reset role;
update billing_candidate.library_read_clearances set expires_at=statement_timestamp()-interval '1 second' where kind='source';
set local role authenticated;
do $$
begin
 if exists(select 1 from public.library_sources where id='f0000000-0000-4000-8000-000000000201') then raise exception 'expired approval exposed source'; end if;
 if exists(select 1 from public.source_chunks where id='f0000000-0000-4000-8000-000000000203') then raise exception 'changed chunk exposed'; end if;
end $$;
reset role;
select set_config('request.jwt.claims','{}',true);
