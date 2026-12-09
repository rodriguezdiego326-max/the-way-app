-- Candidate only: restrict direct client retrieval after an independently approved
-- commercial cutover. No permissions granted to the catalog or chunks here.
-- Approval binds to the exact row snapshot, not a source name or public-domain flag.
create table billing_candidate.library_rights_config (
 singleton boolean primary key check(singleton),
 enabled boolean not null default false
);
insert into billing_candidate.library_rights_config values(true,false);
create table billing_candidate.library_read_clearances (
 kind text not null check(kind in ('source','chunk')),
 row_id uuid not null,
 row_sha256 text not null check(row_sha256 ~ '^[0-9a-f]{64}$'),
 rights_reference text not null check(length(btrim(rights_reference))>0),
 worldwide_commercial_display boolean not null check(worldwide_commercial_display),
 expires_at timestamptz not null check(isfinite(expires_at)),
 primary key(kind,row_id)
);
alter table billing_candidate.library_rights_config enable row level security;
alter table billing_candidate.library_read_clearances enable row level security;
revoke all on billing_candidate.library_rights_config,billing_candidate.library_read_clearances from public,anon,authenticated,service_role;
-- Private global rights lookup: no user records, no dynamic SQL. The read
-- policies also require the pre-existing permissive policies to allow a row.
create function private.billing_library_row_allowed(p_kind text,p_id uuid,p_snapshot jsonb)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare v_enabled boolean;
begin
 select c.enabled into v_enabled from billing_candidate.library_rights_config c where c.singleton;
 if v_enabled is false then return true; end if;
 if v_enabled is distinct from true or auth.uid() is null or p_id is null or p_snapshot is null then return false; end if;
 return exists(select 1 from billing_candidate.library_read_clearances c
 where c.kind=p_kind and c.row_id=p_id and c.worldwide_commercial_display
 and c.expires_at>statement_timestamp()
 and c.row_sha256=encode(sha256(convert_to(p_snapshot::text,'UTF8')),'hex'));
end; $$;
revoke all on function private.billing_library_row_allowed(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function private.billing_library_row_allowed(text,uuid,jsonb) to anon,authenticated;
-- Global switch lookup discloses no private user data. Used only to preserve
-- the existing chunk policy exactly while the candidate is disabled.
create function private.billing_library_legacy_mode()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select not c.enabled from billing_candidate.library_rights_config c where c.singleton),false)
$$;
revoke all on function private.billing_library_legacy_mode() from public,anon,authenticated,service_role;
grant execute on function private.billing_library_legacy_mode() to anon,authenticated;
create policy billing_commercial_library_source_read on public.library_sources
 as restrictive for select to anon,authenticated
 using(private.billing_library_row_allowed('source',id,to_jsonb(library_sources)));
create policy billing_commercial_library_chunk_read on public.source_chunks
 as restrictive for select to anon,authenticated
 using(private.billing_library_row_allowed('chunk',id,to_jsonb(source_chunks))
 and (private.billing_library_legacy_mode() or exists(select 1 from public.library_sources s where s.id=source_chunks.source_id)));
-- Service-role retrieval bypasses RLS; it still needs its independent AI rights
-- gate. Do not treat this as licensing approval or coverage of other tables.
