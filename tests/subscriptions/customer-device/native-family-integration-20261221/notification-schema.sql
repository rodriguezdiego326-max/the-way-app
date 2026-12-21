-- Apply after schema.sql only in the same isolated review candidate.
alter table solapath_sandbox_family_qual.scope
 add column notification_attempts integer not null default 0 check(notification_attempts between 0 and 24);
create table solapath_sandbox_family_qual.notice (
 run_id uuid not null references solapath_sandbox_family_qual.scope(run_id),
 notification_id uuid primary key, notification_type text not null,
 transaction_id text not null references solapath_sandbox_family_qual.receipt(transaction_id),
 signed_at timestamptz not null, applied_at timestamptz not null default clock_timestamp(),
 proof_digest text not null check(proof_digest ~ '^[0-9a-f]{64}$')
);
alter table solapath_sandbox_family_qual.notice enable row level security;
revoke all on solapath_sandbox_family_qual.notice from public,anon,authenticated,service_role;

-- Not customer callable. Scope eligibility and fixture identity survive signout,
-- but no stale or closed scope, no first purchase attachment, no production access.
create function solapath_sandbox_family_qual.notice_gate(p_run uuid,p_allocate boolean)
returns boolean language plpgsql security invoker set search_path='' as $f$
declare s solapath_sandbox_family_qual.scope%rowtype; t timestamptz;
begin
 select * into s from solapath_sandbox_family_qual.scope where run_id=p_run for update;
 t:=clock_timestamp();
 if not found or p_allocate is null or s.state<>'active' or t<s.issued_at or t>=s.expires_at
 or s.original_id is null or s.checkout_attempted is null
 or public.billing_release_enabled() is distinct from false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
 or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
 or exists(select from billing_candidate.customer_sandbox_window)
 or (select count(*) from auth.users u join public.profiles p on p.id=u.id
     where u.raw_app_meta_data->>'solapath_fixture'=s.marker and u.deleted_at is null
     and (u.banned_until is null or u.banned_until<=t)
     and ((u.id=s.owner_id and u.email=s.owner_email and u.created_at=s.owner_created)
       or (u.id=s.adult_id and u.email=s.adult_email and u.created_at=s.adult_created)))<>2
 or exists(select from account_closure.pending_auth where account_id in(s.owner_id,s.adult_id))
 or exists(select from account_closure.in_flight where account_id in(s.owner_id,s.adult_id) and expires_at>t)
 then return false;end if;
 if p_allocate then
  if s.notification_attempts>=24 then return false;end if;
  update solapath_sandbox_family_qual.scope set notification_attempts=notification_attempts+1 where run_id=p_run;
 elsif s.notification_attempts=0 then return false;end if;
 return true;
end $f$;
revoke all on function solapath_sandbox_family_qual.notice_gate(uuid,boolean) from public,anon,authenticated,service_role;

create function solapath_sandbox_family_qual.apply_notice(p_run uuid,p_id uuid,p_type text,p_signed timestamptz,p_proof jsonb,p_digest text)
returns text language plpgsql security invoker set search_path='' as $f$
declare s solapath_sandbox_family_qual.scope%rowtype; prior solapath_sandbox_family_qual.receipt%rowtype;
 latest solapath_sandbox_family_qual.receipt%rowtype; n solapath_sandbox_family_qual.notice%rowtype;
 item solapath_sandbox_family_qual.receipt%rowtype; t timestamptz;
begin
 if not solapath_sandbox_family_qual.notice_gate(p_run,false) then return 'denied';end if;
 select * into s from solapath_sandbox_family_qual.scope where run_id=p_run for update;
 t:=clock_timestamp();
 if p_id is null or p_type is null or p_type not in ('DID_RENEW','REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW')
 or p_signed is null or p_signed<s.issued_at-interval '60 seconds' or p_signed>t+interval '60 seconds'
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or jsonb_typeof(p_proof) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_proof))<>10
 or p_proof->>'environment' is distinct from 'Sandbox'
 or p_proof->>'bundleId' is distinct from 'com.rfgforge.solapath.staging'
 or p_proof->>'product' is distinct from 'com.rfgforge.solapath.staging.family.monthly'
 or p_proof->>'account' is distinct from s.owner_id::text
 or p_proof->>'original' is distinct from s.original_id
 or jsonb_typeof(p_proof->'invalidated') is distinct from 'boolean'
 or coalesce(p_proof->>'transaction','') !~ '^[0-9]{1,30}$'
 or coalesce(p_proof->>'purchased','') !~ '^\d{4}-\d{2}-\d{2}T'
 or coalesce(p_proof->>'expires','') !~ '^\d{4}-\d{2}-\d{2}T'
 or coalesce(p_proof->>'signed','') !~ '^\d{4}-\d{2}-\d{2}T'
 then return 'rejected';end if;
 begin
  item.run_id:=p_run;item.original_id:=p_proof->>'original';item.transaction_id:=p_proof->>'transaction';
  item.purchased_at:=(p_proof->>'purchased')::timestamptz;item.expires_at:=(p_proof->>'expires')::timestamptz;
  item.signed_at:=(p_proof->>'signed')::timestamptz;item.invalidated:=(p_proof->>'invalidated')::boolean;
 exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then return 'rejected';end;
 if item.purchased_at>t or item.expires_at<=item.purchased_at or item.signed_at<item.purchased_at
 or item.signed_at>t+interval '60 seconds' or item.expires_at>item.purchased_at+interval '1 year' then return 'rejected';end if;
 select * into n from solapath_sandbox_family_qual.notice where notification_id=p_id;
 if found then
  if (n.run_id,n.notification_type,n.transaction_id,n.signed_at,n.proof_digest) is distinct from
      (p_run,p_type,item.transaction_id,p_signed,p_digest) then return 'conflict';end if;
  return 'duplicate';
 end if;
 if exists(select from billing_candidate.customer_sandbox_receipts r where r.original_id=item.original_id or r.transaction_id=item.transaction_id)
 or exists(select from billing_candidate.staging_family_sandbox_claims r where r.original_transaction_id=item.original_id or r.transaction_id=item.transaction_id)
 or exists(select from billing_candidate.lineages r where r.original_transaction_id=item.original_id)
 or exists(select from billing_candidate.transaction_owners r where r.transaction_id=item.transaction_id)
 then return 'conflict';end if;
 select * into prior from solapath_sandbox_family_qual.receipt where transaction_id=item.transaction_id;
 if found then
  if (prior.run_id,prior.original_id,prior.purchased_at,prior.expires_at) is distinct from
     (item.run_id,item.original_id,item.purchased_at,item.expires_at) then return 'conflict';end if;
  if p_type in ('REFUND','REVOKE') then
   if not item.invalidated then return 'rejected';end if;
   update solapath_sandbox_family_qual.receipt set invalidated=true,signed_at=greatest(signed_at,item.signed_at)
    where transaction_id=item.transaction_id;
  elsif p_type='DID_RENEW' and (prior.invalidated or item.invalidated) then return 'rejected';
  end if;
 else
  -- No notice can establish an original lineage or skip an unknown period.
  if p_type<>'DID_RENEW' or item.invalidated or item.expires_at<=t then return 'rejected';end if;
  select * into latest from solapath_sandbox_family_qual.receipt where run_id=p_run order by purchased_at desc limit 1;
  if not found or latest.invalidated or item.purchased_at<>latest.expires_at
   or exists(select from billing_candidate.staging_family_apple_sandbox_events e where e.account_id=s.owner_id and e.original_transaction_id=item.original_id and e.notification_type in ('REFUND','REVOKE') and e.transaction_id in(latest.transaction_id,item.transaction_id))
  then return 'rejected';end if;
  insert into solapath_sandbox_family_qual.receipt values(p_run,item.transaction_id,item.original_id,item.purchased_at,item.expires_at,item.signed_at,false,t);
 end if;
 -- EXPIRED / DID_FAIL_TO_RENEW observe only; never extend or cut a valid paid period early.
 insert into solapath_sandbox_family_qual.notice(run_id,notification_id,notification_type,transaction_id,signed_at,proof_digest)
 values(p_run,p_id,p_type,item.transaction_id,p_signed,p_digest);
 return 'recorded';
 exception when unique_violation then return 'conflict';
end $f$;
revoke all on function solapath_sandbox_family_qual.apply_notice(uuid,uuid,text,timestamptz,jsonb,text) from public,anon,authenticated,service_role;
