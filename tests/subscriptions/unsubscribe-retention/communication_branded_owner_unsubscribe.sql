CREATE OR REPLACE FUNCTION private.communication_branded_owner_unsubscribe(p_token text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid; g uuid; t private.communication_branded_owner_attempts%rowtype; token_digest text;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 token_digest:=private.communication_email_address_hash(p_token);
 select owner_id into u from private.communication_branded_owner_attempts where token_hash=token_digest;
 if u is null then return true;end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for update;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for update;
 select * into t from private.communication_branded_owner_attempts where owner_id=u and token_hash=token_digest for update;
 if not found or t.unsubscribed_at is not null or t.token_expires_at is null or t.token_expires_at<=clock_timestamp() or g is distinct from t.generation or not private.communication_email_eligible(u) then return true;end if;
 update private.communication_preferences set opted_in=false,updated_at=clock_timestamp() where profile_id=u and channel='email';
 update private.communication_branded_owner_attempts set unsubscribed_at=clock_timestamp() where id=t.id;
 return true;
end;
$function$
