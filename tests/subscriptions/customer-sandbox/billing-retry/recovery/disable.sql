-- After restoring the original edge functions, disable only the new routes.
-- Preserve the private audit rows, existing receipt history and original RPCs.
drop function public.billing_record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz);
drop function public.billing_recover_sandbox_status(uuid,uuid);
drop function billing_candidate.record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz);
drop function billing_candidate.recover_sandbox_status(uuid,uuid);
