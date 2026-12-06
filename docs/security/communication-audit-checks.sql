-- Staging-only structural assertions; run after applying candidate.
-- Read-only catalog checks, no real communications.
do $$
declare role_name text; tbl regclass:='private.communication_audit_events'::regclass;
 rpc regprocedure:='public.communication_audit_history(text,text,uuid,timestamptz,timestamptz,bigint,integer)'::regprocedure;
begin
 if not (select relrowsecurity from pg_class where oid=tbl) then raise exception 'audit RLS disabled';end if;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(role_name,tbl,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
   raise exception 'unexpected audit table privilege: %',role_name;
  end if;
  if has_sequence_privilege(role_name,'private.communication_audit_events_id_seq','USAGE,SELECT,UPDATE') then raise exception 'unexpected audit sequence privilege: %',role_name;end if;
  if has_function_privilege(role_name,'private.communication_capture_audit()','EXECUTE') then raise exception 'unexpected audit capture execute: %',role_name;end if;
 end loop;
 if has_function_privilege('anon',rpc,'EXECUTE') or has_function_privilege('service_role',rpc,'EXECUTE') or not has_function_privilege('authenticated',rpc,'EXECUTE') then raise exception 'unexpected audit RPC grants';end if;
 if (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and not t.tgisinternal and t.tgname like 'communication_audit_%' and t.tgenabled='O')<>11 then raise exception 'audit triggers missing or disabled';end if;
 if exists(select 1 from information_schema.columns where table_schema='private' and table_name='communication_audit_events' and column_name not in ('id','recorded_at','actor_id','actor_kind','campaign_owner_id','draft_id','revision','channel','event_type','outcome','source_id')) then raise exception 'unexpected audit data field';end if;
end;
$$;

-- Also required in an isolated staging project with test accounts:
-- 1. Anon, ordinary member, church admin, AAL1 owner, revoked owner session
--    cannot read audit history; live AAL2 App Owner can.
-- 2. Create/revise/archive draft; review/prepare/cancel plan; push review and
--    no-send rehearsal; in-app review/arm/publish/withdraw using test recipients.
--    Verify one event per successful transition, matching source and actor.
-- 3. Simulate external owner-test status transitions WITHOUT calling a provider.
--    Verify accepted is provider acceptance only, not delivery; worker has
--    backend actor context when auth.uid() is null, original owner remains separate.
-- 4. Repeat cancel/withdraw/status updates; no duplicate transition event.
--    Force rollback and verify state and audit event both roll back.
-- 5. Verify role denial of direct writes, deletes and truncate. In privileged
--    staging transaction verify guard rejects updates/deletes/truncate.
-- 6. Test filters, invalid date ranges, paging >100 events, no recipient data.
-- 7. Check all existing Build 214 flows and ensure no external sending unlocked.
