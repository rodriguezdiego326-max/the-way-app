create function public.billing_record_sandbox_ordinary_proof(p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_expires timestamptz,p_tx_signed timestamptz,p_tx_hash text)
returns text language sql security invoker set search_path='' as $$
 select billing_candidate.record_sandbox_ordinary_proof(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
    p_account,p_purchase,p_expires,p_tx_signed,p_tx_hash);
$$;
revoke all on function public.billing_record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text)
 from public,anon,authenticated,service_role;
grant execute on function public.billing_record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;
