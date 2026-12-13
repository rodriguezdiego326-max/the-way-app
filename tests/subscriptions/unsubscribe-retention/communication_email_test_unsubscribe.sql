CREATE OR REPLACE FUNCTION public.communication_email_test_unsubscribe(p_token text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t private.communication_email_unsubscribe_tests%rowtype; u uuid; g uuid;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return true;end if;
 select profile_id into u from private.communication_email_unsubscribe_tests where token_hash=private.communication_email_address_hash(p_token);
 if u is null then return private.communication_branded_owner_unsubscribe(p_token);end if;
 perform 1 from auth.users where id=u for share;
 perform 1 from private.communication_preferences where profile_id=u and channel='email' for update;
 select generation into g from private.communication_email_enrollments where profile_id=u and revoked_at is null for update;
 select * into t from private.communication_email_unsubscribe_tests where profile_id=u and token_hash=private.communication_email_address_hash(p_token) for update;
 if not found or t.used_at is not null or t.expires_at<=clock_timestamp() or g is distinct from t.generation then return true;end if;
 if not private.communication_email_eligible(u) then return true;end if;
 update private.communication_preferences set opted_in=false,updated_at=clock_timestamp() where profile_id=u and channel='email';
 update private.communication_email_unsubscribe_tests set used_at=clock_timestamp() where profile_id=u and token_hash=t.token_hash;
 return true;
end;
$function$
