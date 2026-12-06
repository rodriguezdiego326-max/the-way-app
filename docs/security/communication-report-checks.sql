-- Build 216 reporting and reconciliation tests, disposable database only.
begin;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000002"}',true);
do $t$
begin
 begin perform public.communication_admin_report();raise exception 'nonowner report allowed';exception when insufficient_privilege then null;end;
 begin perform public.communication_reconciliation_queue();raise exception 'nonowner queue allowed';exception when insufficient_privilege then null;end;
 begin perform public.communication_reconciliation_record('external',gen_random_uuid(),'unknown','inconclusive',true);raise exception 'nonowner review allowed';exception when insufficient_privilege then null;end;
end
$t$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $t$
declare r jsonb; q jsonb; d uuid:='46000000-0000-4000-8000-000000000001'; a jsonb;
begin
 r:=public.communication_admin_report();q:=public.communication_reconciliation_queue();
 if r->>'paused'<>'true' or r->>'automatic_purge_enabled'<>'false' or r->>'retention_review_days'<>'365' or r->>'production_email_enabled'<>'false' or q->>'production_delivery_enabled'<>'false' or q->>'total'<>'0' then raise exception 'initial report mismatch';end if;
 perform public.communication_global_set_paused(false,(public.communication_global_status()->>'generation')::uuid,true);
 perform public.communication_preferences_set('email',true);
 perform public.communication_draft_save(d,0,'email','all','Fixture','Body','Prueba','Texto');
 perform public.communication_external_set_enabled(true);
 a:=public.communication_external_reserve(d,1,'en',null,true);
 perform set_config('test.report_attempt',a->>'id',true);
end
$t$;
reset role;
set local role service_role;
select set_config('request.jwt.claims','{}',true);
do $t$
declare a uuid:=current_setting('test.report_attempt')::uuid; u uuid:='10000000-0000-4000-8000-000000000001';
begin
 if public.communication_external_claim(a,u) is null then raise exception 'claim missing';end if;
 if not public.communication_external_record(a,u,'unknown') then raise exception 'record missing';end if;
end
$t$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $t$
declare a uuid:=current_setting('test.report_attempt')::uuid; r jsonb; q jsonb;
begin
 q:=public.communication_reconciliation_queue();
 if q->>'total'<>'1' or q->'attempts'->0->>'status'<>'unknown' then raise exception 'queue mismatch';end if;
 begin perform public.communication_reconciliation_record('external',a,'attempting','inconclusive',true);raise exception 'stale status accepted';exception when invalid_parameter_value then null;end;
 begin perform public.communication_reconciliation_record('external',a,'unknown','inconclusive',false);raise exception 'unconfirmed review accepted';exception when invalid_parameter_value then null;end;
 r:=public.communication_reconciliation_record('external',a,'unknown','no_send_evidence',true);
 if r->>'created'<>'true' or r->>'guard_retained'<>'true' then raise exception 'review result mismatch';end if;
 r:=public.communication_reconciliation_record('external',a,'unknown','no_send_evidence',true);
 if r->>'created'<>'false' then raise exception 'review duplicate';end if;
 q:=public.communication_reconciliation_queue();
 if q->>'total'<>'1' or q->'attempts'->0->'latest_review'->>'disposition'<>'no_send_evidence' or jsonb_array_length(q->'recent_reviews')<>1 then raise exception 'review history mismatch';end if;
 r:=public.communication_admin_report();
 if r->>'owner_unresolved'<>'1' or r->>'owner_reviews_30d'<>'1' then raise exception 'report count mismatch';end if;
 perform public.communication_global_set_paused(true,null,true);
end
$t$;
reset role;
do $t$
declare a uuid:=current_setting('test.report_attempt')::uuid; role_name text;
begin
 if (select status from private.communication_external_tests where id=a) is distinct from 'unknown' or not exists(select 1 from private.communication_owner_test_guard where source_id=a) then raise exception 'review altered delivery status or lock';end if;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,'private.communication_reconciliation_reviews','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'review table privilege leaked';end if;
 end loop;
 begin delete from private.communication_reconciliation_reviews where source_id=a;raise exception 'review deletion allowed';exception when insufficient_privilege then null;end;
end
$t$;
-- Retention is a report only; prove old rows remain and numeric review IDs
-- sort correctly across digit boundaries.
insert into private.communication_audit_events(recorded_at,actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
values(now()-interval '366 days','10000000-0000-4000-8000-000000000001','authenticated_context','10000000-0000-4000-8000-000000000001',null,null,'control','campaign_paused','recorded',gen_random_uuid());
insert into private.communication_reconciliation_reviews(actor_id,draft_id,channel,source_kind,source_id,observed_status,disposition,recorded_at)
select '10000000-0000-4000-8000-000000000001','46000000-0000-4000-8000-000000000001','email','external',gen_random_uuid(),'unknown','inconclusive',now()-interval '366 days' from generate_series(1,12);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $t$
declare r jsonb; q jsonb;
begin
 r:=public.communication_admin_report();q:=public.communication_reconciliation_queue();
 if r->>'audit_review_due'<>'1' or r->>'reconciliation_review_due'<>'12' or r->>'automatic_purge_enabled'<>'false' then raise exception 'retention counts mismatch';end if;
 if jsonb_array_length(q->'recent_reviews')<>13 or exists(select 1 from jsonb_array_elements(q->'recent_reviews') with ordinality a(e,n) join jsonb_array_elements(q->'recent_reviews') with ordinality b(e,n) on b.n=a.n+1 where (a.e->>'id')::bigint<=(b.e->>'id')::bigint) then raise exception 'review history ordering failed';end if;
end
$t$;
reset role;
do $t$
begin
 if (select count(*) from private.communication_reconciliation_reviews where recorded_at<now()-interval '365 days')<>12 then raise exception 'old reviews removed';end if;
 if (select count(*) from private.communication_audit_events where recorded_at<now()-interval '365 days')<>1 then raise exception 'old audit removed';end if;
end
$t$;
rollback;
