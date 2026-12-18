begin read only;
select (select count(*)=2 and bool_and(not has_function_privilege('anon',oid,'execute')
  and not has_function_privilege('authenticated',oid,'execute')
  and has_function_privilege('service_role',oid,'execute') and proconfig=array['search_path=""']
  and prosecdef=(proname='record_sandbox_retry')) from pg_proc where oid in
 ('public.billing_record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text)'::regprocedure,
 'billing_candidate.record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text)'::regprocedure)) as scoped_routines,
 (select relrowsecurity and not has_table_privilege('anon',oid,'select,insert,update,delete')
 and not has_table_privilege('authenticated',oid,'select,insert,update,delete')
 and not has_table_privilege('service_role',oid,'select,insert,update,delete')
 from pg_class where oid='billing_candidate.sandbox_retry_evidence'::regclass) as private_table,
 (select count(*) from billing_candidate.sandbox_retry_evidence) as phase_rows,
 (select public.billing_record_sandbox_retry(null,null,null,'SUBSCRIBED','reconcile',null,null,'retry')='conflict') as rejects_mismatch,
 (select public.billing_record_sandbox_retry(null,null,null,'DID_RENEW','reconcile',null,null,'recovery')='conflict') as rejects_missing_identity;
rollback;