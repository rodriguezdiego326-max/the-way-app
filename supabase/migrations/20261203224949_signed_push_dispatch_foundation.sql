-- Dedicated server-side signing keys, never placed in HTTP headers.
do $$
begin
  if not exists(select 1 from vault.secrets where name='activity_push_signing_v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'activity_push_signing_v1','Activity dispatch signing key',null);
  end if;
  if not exists(select 1 from vault.secrets where name='onboarding_push_signing_v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'onboarding_push_signing_v1','Onboarding dispatch signing key',null);
  end if;
end $$;
create table private.push_dispatch_tickets (
  nonce uuid primary key,
  scope text not null check(scope in ('activity','reminder')),
  subject text not null,
  issued_at bigint not null,
  consumed_at timestamptz
);
create index push_dispatch_tickets_age on private.push_dispatch_tickets(issued_at);
alter table private.push_dispatch_tickets enable row level security;
revoke all on private.push_dispatch_tickets from public,anon,authenticated,service_role;

create function private.issue_push_dispatch_ticket(p_scope text,p_subject text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_key text; v_nonce uuid:=gen_random_uuid(); v_time bigint; v_sig text; v_name text;
begin
  if p_scope='activity' and (p_subject='probe' or p_subject ~ '^activity:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    v_name:='activity_push_signing_v1';
  elsif p_scope='reminder' and p_subject in ('probe','reminder') then v_name:='onboarding_push_signing_v1';
  else raise exception 'invalid_dispatch_subject'; end if;
  select decrypted_secret into strict v_key from vault.decrypted_secrets where name=v_name;
  if v_key is null or length(v_key)<>64 or v_key !~ '^[0-9a-f]{64}$' then raise exception 'invalid_signing_configuration'; end if;
  v_time:=floor(extract(epoch from clock_timestamp()))::bigint;
  delete from private.push_dispatch_tickets where issued_at<v_time-600;
  insert into private.push_dispatch_tickets(nonce,scope,subject,issued_at) values(v_nonce,p_scope,p_subject,v_time);
  v_sig:=encode(extensions.hmac('solapath:push:v1|'||p_scope||'|'||p_subject||'|'||v_nonce::text||'|'||v_time::text,v_key,'sha256'),'hex');
  return jsonb_build_object('Content-Type','application/json','x-solapath-nonce',v_nonce::text,'x-solapath-time',v_time::text,'x-solapath-signature',v_sig);
end; $$;
revoke all on function private.issue_push_dispatch_ticket(text,text) from public,anon,authenticated,service_role;

create function public.consume_signed_push_dispatch(p_scope text,p_subject text,p_nonce uuid,p_issued_at bigint,p_signature text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_name text; v_key text; v_time bigint; v_expected bytea; v_given bytea; v_diff integer:=0; v_count integer; i integer;
begin
  if p_scope='activity' and (p_subject='probe' or p_subject ~ '^activity:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then v_name:='activity_push_signing_v1';
  elsif p_scope='reminder' and p_subject in ('probe','reminder') then v_name:='onboarding_push_signing_v1';
  else return false; end if;
  if p_nonce is null or p_issued_at is null or p_signature is null or p_signature !~ '^[0-9a-f]{64}$' then return false; end if;
  v_time:=floor(extract(epoch from clock_timestamp()))::bigint;
  if p_issued_at not between v_time-180 and v_time+5 then return false; end if;
  if not exists(select 1 from private.push_dispatch_tickets t where t.nonce=p_nonce and t.scope=p_scope and t.subject=p_subject and t.issued_at=p_issued_at and t.consumed_at is null) then return false; end if;
  select decrypted_secret into strict v_key from vault.decrypted_secrets where name=v_name;
  if v_key is null or length(v_key)<>64 or v_key !~ '^[0-9a-f]{64}$' then return false; end if;
  v_expected:=extensions.hmac('solapath:push:v1|'||p_scope||'|'||p_subject||'|'||p_nonce::text||'|'||p_issued_at::text,v_key,'sha256');
  v_given:=decode(p_signature,'hex');
  for i in 0..31 loop v_diff:=v_diff | (get_byte(v_expected,i) # get_byte(v_given,i)); end loop;
  if v_diff<>0 then return false; end if;
  update private.push_dispatch_tickets set consumed_at=clock_timestamp() where nonce=p_nonce and scope=p_scope and subject=p_subject and issued_at=p_issued_at and consumed_at is null;
  get diagnostics v_count=row_count; return v_count=1;
end; $$;
revoke all on function public.consume_signed_push_dispatch(text,text,uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.consume_signed_push_dispatch(text,text,uuid,bigint,text) to service_role;
