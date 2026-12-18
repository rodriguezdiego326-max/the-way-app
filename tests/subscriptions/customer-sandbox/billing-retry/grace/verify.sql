begin read only;
select (select count(*)=6 and bool_and(not has_function_privilege('anon',oid,'execute')
  and not has_function_privilege('authenticated',oid,'execute')
  and has_function_privilege('service_role',oid,'execute') and proconfig=array['search_path=""']
  and prosecdef=(pronamespace='billing_candidate'::regnamespace))
 from pg_proc where oid in (
 'billing_candidate.record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz)'::regprocedure,
 'public.billing_record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz)'::regprocedure,
 'billing_candidate.record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz)'::regprocedure,
 'public.billing_record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz)'::regprocedure,
 'billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure,
 'public.billing_recover_sandbox_status(uuid,uuid)'::regprocedure)) as scoped_routines,
 (select relrowsecurity and not has_table_privilege('anon',oid,'select,insert,update,delete')
 and not has_table_privilege('authenticated',oid,'select,insert,update,delete')
 and not has_table_privilege('service_role',oid,'select,insert,update,delete')
 from pg_class where oid='billing_candidate.sandbox_family_grace'::regclass) as private_table,
 (select count(*) from billing_candidate.sandbox_family_grace) as grace_rows,
 (select not prosecdef and proconfig=array['search_path=""']
   and not has_function_privilege('anon',oid,'execute')
   and not has_function_privilege('authenticated',oid,'execute')
   and not has_function_privilege('service_role',oid,'execute')
   from pg_proc where oid='billing_candidate.family_grace_deadline(uuid)'::regprocedure) as private_reader,
 (select md5(prosrc) from pg_proc where oid='billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure) as status_hash,
 (select count(*) from billing_candidate.sandbox_recovery_proofs) as pending_or_historical,
 (select count(*) from billing_candidate.customer_sandbox_receipts) as receipts,
 (select count(*) from billing_candidate.customer_sandbox_window) as windows,
 (billing_candidate.release_enabled() is false
 and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
 and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
 and (select enabled from billing_candidate.grace_config where singleton) is false) as isolated;
rollback;
