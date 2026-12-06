-- Disposable PostgreSQL only; never run synthetic audit inserts in production.
begin;
update public.profiles set display_name='Fixture Owner' where id='10000000-0000-4000-8000-000000000001';
update public.profiles set display_name='Unrelated Member' where id='10000000-0000-4000-8000-000000000002';
do $check$
declare r text; fn regprocedure:='private.communication_audit_owner_display_name(uuid)'::regprocedure;
begin
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(r,fn,'EXECUTE') then raise exception 'name helper leaked to %',r;end if;
 end loop;
 if private.communication_audit_owner_display_name('10000000-0000-4000-8000-000000000001') is distinct from 'Fixture Owner' then raise exception 'owner name missing';end if;
 if private.communication_audit_owner_display_name('10000000-0000-4000-8000-000000000002') is not null then raise exception 'non-owner label leaked';end if;
 if private.communication_audit_owner_display_name('10000000-0000-4000-8000-000000000099') is not null then raise exception 'missing account leaked';end if;
end
$check$;
-- Insert test-only event with ordinary actor and owner attribution to prove
-- the same returned row can preserve actor ID without naming the member.
insert into private.communication_audit_events(actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
values('10000000-0000-4000-8000-000000000002','authenticated_context','10000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000099',1,'email','owner_external_test_status','blocked',gen_random_uuid());
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $check$
declare e jsonb;
begin
 e:=public.communication_audit_history(p_actor:='10000000-0000-4000-8000-000000000002')->'events'->0;
 if e->>'actor_id' is distinct from '10000000-0000-4000-8000-000000000002' or e->>'actor_display_name' is not null or e->>'campaign_owner_display_name' is distinct from 'Fixture Owner' then raise exception 'actor scope failed';end if;
end
$check$;
rollback;
