-- Append to the reviewed guard in one transaction; ALWAYS roll back. No real
-- login, customer data, provider, or account deletion. Claims are simulated.
DO $exercise$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid();
  c uuid:=gen_random_uuid(); sc uuid:=gen_random_uuid(); phase text; route text; got jsonb;
  checks int:=0; denied boolean;
BEGIN
  INSERT INTO auth.users(id,email) VALUES(a,'export-closure-a-'||a||'@example.invalid'),(b,'export-closure-b-'||b||'@example.invalid'),(c,'export-closure-c-'||c||'@example.invalid');
  INSERT INTO public.profiles(id,display_name) VALUES(a,'Synthetic export A'),(b,'Synthetic export B');
  INSERT INTO auth.sessions(id,user_id,not_after) VALUES(sa,a,clock_timestamp()+interval '1 hour'),(sb,b,clock_timestamp()+interval '1 hour'),(sc,c,clock_timestamp()+interval '1 hour');
  FOREACH phase IN ARRAY ARRAY['active','active_lease','elapsed_lease','pending_auth','expired_session','no_profile','survivor'] LOOP
    RESET ROLE;
    IF phase='active_lease' THEN INSERT INTO account_closure.in_flight(account_id,attempt,expires_at) VALUES(a,gen_random_uuid(),'infinity');
    ELSIF phase='elapsed_lease' THEN UPDATE account_closure.in_flight SET expires_at='-infinity' WHERE account_id=a;
    ELSIF phase='pending_auth' THEN INSERT INTO account_closure.pending_auth(account_id) VALUES(a);
    ELSIF phase='expired_session' THEN DELETE FROM account_closure.pending_auth WHERE account_id=a; UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 minute' WHERE id=sa;
    END IF;
    PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','exp',extract(epoch from clock_timestamp()+interval '1 hour'),'sub',CASE WHEN phase='survivor' THEN b WHEN phase='no_profile' THEN c ELSE a END,'session_id',CASE WHEN phase='survivor' THEN sb WHEN phase='no_profile' THEN sc ELSE sa END)::text,true);
    SET LOCAL ROLE authenticated;
    FOREACH route IN ARRAY ARRAY['public.export_my_push_records_v1','public.export_my_billing_records_v1','public.export_my_community_records_v1','public.export_my_former_household_invitations_v1','public.export_my_communication_preferences_v1','public.export_my_communication_email_history_v1'] LOOP
      denied:=false; got:=NULL;
      BEGIN EXECUTE format('select %s()',route) INTO got;
      EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
      IF phase IN ('active','elapsed_lease','survivor') THEN
        IF denied OR got->>'schema_version' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'unexpected export denial % %',phase,route; END IF;
      ELSE
        IF NOT denied THEN RAISE EXCEPTION 'unexpected export access % %',phase,route; END IF;
      END IF;
      checks:=checks+1;
    END LOOP;
  END LOOP;
  RESET ROLE;
  IF checks<>42 THEN RAISE EXCEPTION 'incomplete closure guard checks'; END IF;
  PERFORM set_config('solapath.qa_export_closure_count',checks::text,true);
END;
$exercise$;
SELECT current_setting('solapath.qa_export_closure_count')::integer AS passed;

