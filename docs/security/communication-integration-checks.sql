-- Disposable database integration smoke tests. No provider call is made.
begin;
-- Verify application/service roles cannot access the new private tables.
do $$
declare r text; t text;
begin
 foreach t in array array['private.communication_global_control','private.communication_owner_test_guard','private.communication_audit_events'] loop
  if not (select relrowsecurity from pg_class where oid=t::regclass) then raise exception 'missing RLS %',t;end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') then raise exception 'unexpected privilege % %',r,t;end if;
  end loop;
 end loop;
 if has_function_privilege('anon','public.communication_global_status()','EXECUTE')
 or has_function_privilege('service_role','public.communication_global_set_paused(boolean,uuid,boolean)','EXECUTE')
 or has_function_privilege('authenticated','public.communication_external_record(uuid,uuid,text)','EXECUTE')
 or not has_function_privilege('service_role','public.communication_external_record(uuid,uuid,text)','EXECUTE')
 then raise exception 'unexpected RPC ACL';end if;
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'communication_%' and (p.prosrc like '%private.communication_require_campaign_open()%' or p.prosrc like '%private.communication_campaign_open()%'))<>15
 then raise exception 'missing execution gate';end if;
end;
$$;

set local role authenticated;
-- Member, church admin, AAL1 owner and missing live session must be denied.
do $$
declare claims text;
begin
 foreach claims in array array[
 '{"sub":"10000000-0000-4000-8000-000000000002","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000002"}',
 '{"sub":"10000000-0000-4000-8000-000000000003","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000003"}',
 '{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal1","session_id":"20000000-0000-4000-8000-000000000001"}',
 '{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000099"}'
 ] loop
  perform set_config('request.jwt.claims',claims,true);
  begin perform public.communication_global_status();raise exception 'status authorization bypass';exception when insufficient_privilege then null;end;
  begin perform public.communication_global_set_paused(false,null,true);raise exception 'pause authorization bypass';exception when insufficient_privilege then null;end;
  begin perform public.communication_audit_history();raise exception 'audit authorization bypass';exception when insufficient_privilege then null;end;
 end loop;
end;
$$;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);

-- Actual Build 214 RPCs with the three candidates installed.
do $$
declare d uuid:='40000000-0000-4000-8000-000000000001'; p jsonb; review jsonb; old_review uuid; ctl jsonb; old_generation uuid; res jsonb;
begin
 ctl:=public.communication_global_status();
 if ctl->>'paused'<>'true' or ctl->>'production_email_enabled'<>'false' or ctl->>'production_push_enabled'<>'false' then raise exception 'bad initial control';end if;
 old_generation:=(ctl->>'generation')::uuid;
 perform public.communication_preferences_set('in_app',true);
 perform public.communication_draft_save(d,0,'in_app','all','Synthetic title','Synthetic body','Titulo de prueba','Texto de prueba');
 p:=public.communication_campaign_preview(d,1);
 perform public.communication_campaign_prepare(d,1,(p->>'preview_id')::uuid,true);
 begin perform public.communication_in_app_publication_review(d,1);raise exception 'paused review succeeded';exception when insufficient_privilege then null;end;
 begin perform public.communication_external_set_enabled(true);raise exception 'paused enable succeeded';exception when insufficient_privilege then null;end;
 begin perform public.communication_global_set_paused(false,old_generation,false);raise exception 'unconfirmed resume succeeded';exception when invalid_parameter_value then null;end;
 ctl:=public.communication_global_set_paused(false,old_generation,true);
 if ctl->>'paused'<>'false' then raise exception 'resume failed';end if;
 review:=public.communication_in_app_publication_review(d,1);
 old_review:=(review->>'preview_id')::uuid;
 if not public.communication_in_app_publication_arm(old_review,true) then raise exception 'arm failed';end if;
 ctl:=public.communication_global_set_paused(true,null,true);
 if ctl->>'paused'<>'true' then raise exception 'pause failed';end if;
 begin perform public.communication_global_set_paused(false,old_generation,true);raise exception 'stale resume succeeded';exception when invalid_parameter_value then if sqlerrm<>'refresh_global_control_required' then raise;end if;end;
 if (public.communication_global_status()->>'paused') is distinct from 'true' or (public.communication_global_status()->>'generation') is distinct from (ctl->>'generation') then raise exception 'stale resume changed control state';end if;
 perform public.communication_global_set_paused(false,(ctl->>'generation')::uuid,true);
 begin perform public.communication_in_app_publication_arm(old_review,true);raise exception 'stale review armed';exception when invalid_parameter_value then null;end;
 review:=public.communication_in_app_publication_review(d,1);
 if not public.communication_in_app_publication_arm((review->>'preview_id')::uuid,true) then raise exception 'fresh arm failed';end if;
 res:=public.communication_in_app_publication_publish((review->>'preview_id')::uuid,1,0,true);
 if res->>'status'<>'published' or res->>'recipient_count'<>'1' then raise exception 'publication count incorrect';end if;
 begin perform public.communication_in_app_publication_publish((review->>'preview_id')::uuid,1,0,true);raise exception 'duplicate publication succeeded';exception when insufficient_privilege or invalid_parameter_value or unique_violation then null;end;
 if not public.communication_in_app_publication_withdraw((res->>'id')::uuid,true) then raise exception 'withdraw failed';end if;
 if not public.communication_in_app_publication_withdraw((res->>'id')::uuid,true) then raise exception 'idempotent withdrawal failed';end if;
end;
$$;

-- Real push review and rehearsal, using only a synthetic fixture device.
do $$
declare d uuid:='40000000-0000-4000-8000-000000000002'; p jsonb; r jsonb; res jsonb;
begin
 perform public.communication_preferences_set('push',true);
 perform public.communication_draft_save(d,0,'push','all','Push fixture','Test body','Prueba push','Texto');
 p:=public.communication_campaign_preview(d,1);
 perform public.communication_campaign_prepare(d,1,(p->>'preview_id')::uuid,true);
 r:=public.communication_push_review(d,1);
 res:=public.communication_push_rehearse((r->>'review_id')::uuid,1,1,true);
 if res->>'sent'<>'0' or res->>'delivery_enabled'<>'false' then raise exception 'rehearsal lock mismatch';end if;
 begin perform public.communication_push_rehearse((r->>'review_id')::uuid,1,1,true);raise exception 'rehearsal replay succeeded';exception when invalid_parameter_value then null;end;
end;
$$;

-- Reserve owner-only external email, then block cross-mode and language/revision bypass.
do $$
declare d uuid:='40000000-0000-4000-8000-000000000003'; r jsonb; f text:=repeat('a',64);
begin
 perform public.communication_preferences_set('email',true);
 perform public.communication_email_enroll(true);
 perform public.communication_draft_save(d,0,'email','all','Email fixture','Test body','Correo de prueba','Texto');
 perform public.communication_external_set_enabled(true);
 r:=public.communication_external_reserve(d,1,'en',null,true);
 if r->>'created'<>'true' then raise exception 'reservation failed';end if;
 perform set_config('test.attempt',r->>'id',true);
 r:=public.communication_external_reserve(d,1,'en',null,true);
 if r->>'created'<>'false' then raise exception 'replay created new reservation';end if;
 perform public.communication_branded_owner_arm(true,f);
 begin perform public.communication_branded_owner_reserve(d,1,'es',true,f);raise exception 'cross-mode duplicate succeeded';exception when insufficient_privilege then if sqlerrm<>'unresolved_owner_test' then raise;end if;end;
end;
$$;

-- Simulate an authorized service claim, but never call a provider.
reset role;
set local role service_role;
select set_config('request.jwt.claims','{}',true);
do $$
declare owner_ref uuid:='10000000-0000-4000-8000-000000000001'; attempt uuid:=current_setting('test.attempt')::uuid; claim jsonb;
begin
 claim:=public.communication_external_claim(attempt,owner_ref);
 if claim is null or claim->>'id'<>attempt::text then raise exception 'service claim failed';end if;
 if public.communication_external_claim(attempt,owner_ref) is not null then raise exception 'duplicate claim';end if;
 if not public.communication_external_record(attempt,owner_ref,'unknown') then raise exception 'result write failed';end if;
 if not public.communication_external_record(attempt,owner_ref,'unknown') then raise exception 'same-result retry failed';end if;
 if public.communication_external_record(attempt,owner_ref,'accepted') then raise exception 'conflicting outcome overwrote history';end if;
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","aal":"aal2","session_id":"20000000-0000-4000-8000-000000000001"}',true);
do $$
declare d uuid:='40000000-0000-4000-8000-000000000003'; page jsonb;
begin
 perform public.communication_draft_save(d,1,'email','all','Email revision','Test body','Revision','Texto');
 begin perform public.communication_external_reserve(d,2,'es',null,true);raise exception 'unknown bypass succeeded';exception when insufficient_privilege then if sqlerrm<>'unresolved_owner_test' then raise;end if;end;
 page:=public.communication_audit_history(p_channel:='control',p_limit:=2);
 if jsonb_array_length(page->'events')<>2 or page->>'next_before_id' is null then raise exception 'audit pagination failed';end if;
 if jsonb_array_length(public.communication_audit_history(p_event:='publication_withdrawn')->'events')<>1 then raise exception 'duplicate withdrawal audit';end if;
 if jsonb_array_length(public.communication_audit_history(p_event:='push_rehearsed')->'events')<>1 then raise exception 'missing rehearsal audit';end if;
 perform public.communication_global_set_paused(true,null,true);
end;
$$;
reset role;
do $$
begin
 if (select count(*) from private.communication_owner_test_guard)<>1 then raise exception 'unknown guard lost';end if;
 if (select count(*) from private.communication_in_app_receipts)<>1 then raise exception 'duplicate recipient';end if;
 if (select count(*) from private.communication_audit_events where event_type='owner_external_test_status' and outcome='unknown')<>1 then raise exception 'duplicate unknown outcome audit';end if;
 begin update private.communication_audit_events set outcome='recorded';raise exception 'audit mutation succeeded';exception when insufficient_privilege then null;end;
end;
$$;
rollback;
