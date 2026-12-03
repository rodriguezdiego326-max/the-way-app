-- Preserve the existing hourly cleanup schedule; replace reusable authentication.
create or replace function private.enqueue_signed_sermon_cleanup()
returns bigint language plpgsql security invoker set search_path='' as $$
begin
 return net.http_post(
  url:='https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/cleanup-sermon-transcription-temp',
  body:='{}'::jsonb,
  headers:=private.issue_push_dispatch_ticket('cleanup','cleanup'),
  timeout_milliseconds:=120000
 );
end; $$;
revoke all on function private.enqueue_signed_sermon_cleanup() from public,anon,authenticated,service_role;
do $$
declare v_job bigint;
begin
 select jobid into strict v_job from cron.job where jobname='sermon-transcription-temp-cleanup';
 perform cron.alter_job(v_job,command:='select private.enqueue_signed_sermon_cleanup();');
end $$;
