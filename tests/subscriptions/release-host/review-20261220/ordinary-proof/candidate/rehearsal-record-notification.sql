CREATE OR REPLACE FUNCTION pg_temp.record_notification(p_environment text, p_id uuid, p_hash text, p_signed timestamp with time zone, p_type text, p_kind text, p_original text, p_transaction text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old pg_temp.notification_inbox%rowtype;
begin
 if p_environment is null or p_environment not in ('Production','Sandbox')
 or p_id is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
 or p_signed is null or not pg_catalog.isfinite(p_signed)
 or p_signed > pg_catalog.clock_timestamp()+interval '60 seconds'
 or p_type is null or p_type !~ '^[A-Z_]{1,64}$'
 or p_kind is null or p_kind not in ('reconcile','test','manual_review')
 or (p_kind='reconcile' and (p_original is null or p_original !~ '^[0-9]{1,30}$'
                           or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'))
 or (p_kind<>'reconcile' and (p_original is not null or p_transaction is not null))
 then return 'conflict'; end if;
 insert into pg_temp.notification_inbox
 (environment,notification_id,payload_hash,signed_at,notification_type,kind,
 original_transaction_id,transaction_id,state)
 values(p_environment,p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
 case p_kind when 'reconcile' then 'queued' when 'test' then 'recorded' else 'review' end)
 on conflict do nothing;
 if found then return 'stored'; end if;
 select * into old from pg_temp.notification_inbox
 where environment=p_environment and notification_id=p_id;
 if (old.payload_hash,old.signed_at,old.notification_type,old.kind,old.original_transaction_id,old.transaction_id)
 is not distinct from (p_hash,p_signed,p_type,p_kind,p_original,p_transaction)
 then return 'already_stored'; end if;
 return 'conflict';
end; $function$
;
