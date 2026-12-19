-- Offline candidate only. Apply within one transaction after verifying
-- the target schema and checking every writer. No historical row is moved.
do $change$
begin
 lock table public.rate_limit_buckets in access exclusive mode nowait;
 if not exists(select from pg_class where oid='public.rate_limit_buckets'::regclass and relrowsecurity)
 or not exists(select from pg_constraint k join pg_attribute a
    on a.attrelid=k.conrelid and k.conkey=array[a.attnum]
    where k.conrelid='public.rate_limit_buckets'::regclass and k.contype='p'
    and a.attname='id' and a.atttypid='uuid'::regtype and a.attnotnull)
 or not exists(select from pg_constraint where conrelid='public.rate_limit_buckets'::regclass
    and pg_get_constraintdef(oid)='UNIQUE (identifier, endpoint)')
 or exists(select from pg_attribute where attrelid='public.rate_limit_buckets'::regclass
    and attname='profile_id' and not attisdropped)
 or not exists(select from pg_attribute where attrelid='public.rate_limit_buckets'::regclass
    and attname='tokens' and format_type(atttypid,atttypmod)='numeric(10,2)' and not attisdropped)
 then raise exception 'review rate table'; end if;
 if exists(select from public.rate_limit_buckets r left join public.profiles p on p.id::text=r.identifier
   where r.endpoint is distinct from 'intelligence' or r.tokens is null or r.tokens not between 0 and 20
   or r.last_refill_at is null or not isfinite(r.last_refill_at)
   or (p.id is null and (r.identifier is distinct from 'anonymous'
      or r.last_refill_at>=statement_timestamp()-interval '30 days')))
 then raise exception 'review rate records'; end if;
 alter table public.rate_limit_buckets
   alter column tokens type numeric(12,6), alter column tokens set not null,
   alter column last_refill_at set not null,
   add column profile_id uuid generated always as (nullif(identifier,'anonymous')::uuid) stored,
   add constraint ask_rate_state check (endpoint='intelligence' and tokens between 0 and 20 and isfinite(last_refill_at));
 alter table public.rate_limit_buckets
   add constraint ask_rate_profile foreign key(profile_id) references public.profiles(id) on delete cascade,
   add constraint ask_rate_identity check(identifier='anonymous' or identifier=profile_id::text);
 -- Existing sentinel remains readable to the service, with no account link.
 -- Even an UPDATE to that record must pass the new-write check.
 alter table public.rate_limit_buckets add constraint ask_rate_owned_write check(profile_id is not null) not valid;
 create index ask_rate_owner_cleanup on public.rate_limit_buckets(profile_id);
 revoke all on public.rate_limit_buckets from public,anon,authenticated,service_role;
 -- PostgREST returns the primary key internally on a representation write.
 -- Only the service can read this legacy row key. It cannot insert or edit it.
 grant select(id,identifier,endpoint,tokens,last_refill_at),insert(identifier,endpoint,tokens,last_refill_at),
       update(tokens,last_refill_at) on public.rate_limit_buckets to service_role;
 if exists(select from unnest(array['anon','authenticated']) r where
    has_any_column_privilege(r,'public.rate_limit_buckets','SELECT,INSERT,UPDATE,REFERENCES'))
 then raise exception 'review column privileges'; end if;
end;
$change$;
