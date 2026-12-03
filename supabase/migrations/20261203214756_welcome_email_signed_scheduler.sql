create table if not exists private.welcome_email_scheduler_state (
 id smallint primary key check(id=1),
 last_minute bigint not null default -1
);
alter table private.welcome_email_scheduler_state enable row level security;
revoke all on private.welcome_email_scheduler_state from public, anon, authenticated;
insert into private.welcome_email_scheduler_state(id,last_minute) values(1,-1) on conflict(id) do nothing;

create or replace function public.consume_welcome_email_tick(p_minute bigint)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_now bigint; v_count integer;
begin
 v_now:=floor(extract(epoch from clock_timestamp())/60)::bigint;
 if p_minute is null or p_minute not between v_now-1 and v_now then return false; end if;
 update private.welcome_email_scheduler_state set last_minute=p_minute where id=1 and last_minute<p_minute;
 get diagnostics v_count=row_count;
 return v_count=1;
end; $$;
revoke all on function public.consume_welcome_email_tick(bigint) from public,anon,authenticated;
grant execute on function public.consume_welcome_email_tick(bigint) to service_role;

create or replace function private.dispatch_welcome_email_tick()
returns bigint language plpgsql security invoker set search_path=''
as $$
declare v_key text; v_minute bigint; v_signature text; v_mode text;
begin
 select mode into v_mode from private.welcome_email_settings where id=1;
 if v_mode is distinct from 'production' then return null; end if;
 if not exists(select 1 from private.welcome_email_jobs where kind='welcome' and (status='pending' or (status in ('claimed','sending') and lease_until<now()))) then return null; end if;
 select decrypted_secret into strict v_key from vault.decrypted_secrets where name='welcome_email_worker_secret_key';
 if v_key is null or left(v_key,10)<>'sb_secret_' then raise exception 'Scheduler credential invalid'; end if;
 v_minute:=floor(extract(epoch from clock_timestamp())/60)::bigint;
 v_signature:=encode(extensions.hmac('solapath:welcome-email-worker:v1:tmdozaxdvammarxsxjai:'||v_minute::text,v_key,'sha256'),'hex');
 return net.http_post(url:='https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/welcome-email-worker',body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-solapath-tick',v_minute::text,'x-solapath-signature',v_signature),timeout_milliseconds:=55000);
end; $$;
revoke all on function private.dispatch_welcome_email_tick() from public,anon,authenticated,service_role;
