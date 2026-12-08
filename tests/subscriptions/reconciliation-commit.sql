-- ISOLATED TEST CANDIDATE ONLY. Not a production migration.
-- Complete an existing production notification lease and write a verified
-- observation in one transaction. Never bind ownership through this path.
create function billing_candidate.commit_reconciliation(
 p_id uuid,p_lease uuid,p_original text,p_account uuid,p_transaction text,
 p_observed timestamptz,p_signed timestamptz,p_product text,p_status integer,
 p_expires timestamptz,p_eligible boolean
) returns text language plpgsql security definer set search_path='' as $$
declare
 v_now timestamptz:=pg_catalog.clock_timestamp();
 v_result text;
begin
 if p_id is null or p_lease is null or p_original is null or p_account is null
 or p_observed is null or not pg_catalog.isfinite(p_observed)
 or p_observed>v_now or p_observed<v_now-interval '2 minutes'
 then return 'retry'; end if;
 perform 1 from billing_candidate.notification_inbox
 where environment='Production' and notification_id=p_id and kind='reconcile'
 and original_transaction_id=p_original and state='leased' and lease_token=p_lease and lease_until>v_now
 for update;
 if not found then return 'retry'; end if;
 perform 1 from billing_candidate.lineages where original_transaction_id=p_original
 and account_id=p_account for update;
 if not found then return 'retry'; end if;
 v_result:=billing_candidate.record_observation(p_original,p_account,p_transaction,p_observed,
 p_signed,p_product,p_status,p_expires,p_eligible,'Production');
 if v_result not in ('stored','already_stored') then return 'retry'; end if;
 if not billing_candidate.finish_notification('Production',p_id,p_lease,true) then
   -- Roll back the ledger write rather than allow an expired lease to grant.
   raise exception 'reconciliation_lease_lost';
 end if;
 return 'committed';
end; $$;
revoke all on function billing_candidate.commit_reconciliation(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.commit_reconciliation(uuid,uuid,text,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean) to service_role;
