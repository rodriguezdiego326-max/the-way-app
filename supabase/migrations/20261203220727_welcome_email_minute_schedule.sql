-- Keep installations reproducible. Fresh deployments remain disabled by default.
-- The dispatch function checks the rollout mode and reads credentials from Vault.
do $$
begin
  if not exists(select 1 from cron.job where jobname='solapath-welcome-email-minute') then
    perform cron.schedule('solapath-welcome-email-minute','* * * * *','select private.dispatch_welcome_email_tick();');
  end if;
end;
$$;
