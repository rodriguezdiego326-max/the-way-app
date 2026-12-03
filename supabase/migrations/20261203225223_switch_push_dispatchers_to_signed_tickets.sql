create or replace function private.dispatch_activity_push()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform net.http_post(
    url := 'https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/push-activity',
    headers := private.issue_push_dispatch_ticket('activity','activity:'||new.id::text),
    body := jsonb_build_object('activity_id',new.id),
    timeout_milliseconds := 15000
  );
  return new;
exception when others then
  raise warning 'activity push dispatch skipped';
  return new;
end; $$;
create or replace function private.enqueue_onboarding_reminder_tick()
returns bigint language plpgsql security definer set search_path='' as $$
declare v_mode text; v_request_id bigint;
begin
  select mode into v_mode from private.onboarding_reminder_rollout where id=1;
  if v_mode is null or v_mode not in ('test_only','production') then return null; end if;
  begin
    select net.http_post(
      url := 'https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/push-onboarding-reminder',
      body := '{}'::jsonb,
      headers := private.issue_push_dispatch_ticket('reminder','reminder'),
      timeout_milliseconds := 120000
    ) into v_request_id;
  exception when others then
    raise exception 'reminder_http_enqueue_failed';
  end;
  return v_request_id;
end; $$;
revoke all on function private.dispatch_activity_push(),private.enqueue_onboarding_reminder_tick() from public,anon,authenticated,service_role;
