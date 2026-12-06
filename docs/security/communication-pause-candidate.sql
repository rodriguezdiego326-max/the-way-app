-- Build 215 emergency pause staging candidate. NOT deployed.
-- Apply after the updated communication-audit-candidate.sql in isolated staging.
-- Quiesce administrative campaign workers during deployment; already claimed
-- external sends are outside this transaction and cannot be recalled.
begin;
create table private.communication_global_control (
 singleton boolean primary key default true check(singleton),
 paused boolean not null default true,
 generation uuid not null default gen_random_uuid(),
 changed_at timestamptz not null default clock_timestamp()
);
alter table private.communication_global_control enable row level security;
revoke all on private.communication_global_control from public,anon,authenticated,service_role;
insert into private.communication_global_control(singleton) values(true);

-- All execution paths acquire this shared row lock before any existing
-- campaign locks. Pause/resume takes an exclusive lock on the same row.
-- Missing row fails closed. No client callable bypass.
create function private.communication_campaign_open()
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare v boolean;
begin
 select not paused into v from private.communication_global_control where singleton for share;
 return coalesce(v,false);
end;
$$;
create function private.communication_require_campaign_open()
returns void language plpgsql volatile security definer set search_path='' as $$
begin
 if not private.communication_campaign_open() then
  raise exception 'administrative_campaigns_paused' using errcode='42501';
 end if;
end;
$$;
revoke all on function private.communication_campaign_open(),private.communication_require_campaign_open() from public,anon,authenticated,service_role;

-- Patch exactly the inspected Build 214 function bodies; fail closed if any
-- definitions have drifted. CREATE OR REPLACE preserves existing identity,
-- ownership, ACLs and authorization/consent/duplicate checks.
-- Exact source fingerprints are a compatibility guard, not a security hash.
do $gate$
declare r record; definition text; guarded text; anchor text:=E'\nbegin\n'; insert_text text; oid_value regprocedure;
begin
 for r in select * from (values
  ('public.communication_branded_owner_arm(boolean,text)','6e05c7ffdb7171be694d27d934637b1d','require'),
  ('public.communication_branded_owner_claim(uuid,uuid,text)','ba7ec5ccc5f4939b2af334c627ade9b8','claim'),
  ('public.communication_branded_owner_reserve(uuid,integer,text,boolean,text)','eff31792f0faca5aee7d77464d94adb9','require'),
  ('public.communication_external_claim(uuid,uuid)','5c7c32d69d2332686521127f6ca247bf','claim'),
  ('public.communication_external_reserve(uuid,integer,text,uuid,boolean)','1aef3dfd78b9d6bbbe78c968eb3a1629','require'),
  ('public.communication_external_set_enabled(boolean)','6f6a29d03c3e8c22d02772d334680d4c','enable'),
  ('public.communication_in_app_pilot_publish(uuid,text,integer,boolean)','27c05c2d13dc1b027eed32e5f95b1bb9','require'),
  ('public.communication_in_app_pilot_set_enabled(boolean)','91dec5daaffafd190e167cd92b82e6d2','enable'),
  ('public.communication_in_app_publication_arm(uuid,boolean)','a6146f2dc3afff88ff1c5bcf9ed9084c','require'),
  ('public.communication_in_app_publication_publish(uuid,integer,integer,boolean)','d3a1499542ffa56c6285b72cebf30797','require'),
  ('public.communication_in_app_publication_review(uuid,integer)','3b86dfe4b8bcdeee0f3f114171d45f2b','require'),
  ('public.communication_push_rehearse(uuid,integer,integer,boolean)','4e187834d5cd4b0cbef022c5f3c20ed3','require'),
  ('public.communication_push_review(uuid,integer)','a6692b59a8d1832aa2fe62c85076bfb0','require'),
  ('public.communication_test_create(uuid,integer,text,boolean)','fb64c7c3ae64412b18a2895f4858a072','require'),
  ('public.communication_test_set_enabled(boolean)','8b21e3adcf1d697c26d348dd94225193','enable')
 ) as f(signature,fingerprint,kind)
 loop
  oid_value:=to_regprocedure(r.signature);
  if oid_value is null then raise exception 'missing campaign gate target: %',r.signature;end if;
  definition:=pg_get_functiondef(oid_value);
  if md5(definition)<>r.fingerprint then raise exception 'campaign function drift: %',r.signature;end if;
  if position(anchor in definition)=0 or
   position(anchor in substring(definition from position(anchor in definition)+length(anchor)))>0
  then raise exception 'ambiguous campaign gate anchor: %',r.signature;end if;
  insert_text:=case r.kind
   when 'claim' then ' if not private.communication_campaign_open() then return null;end if;'
   when 'enable' then ' if p_enabled is distinct from false then perform private.communication_require_campaign_open();end if;'
   else ' perform private.communication_require_campaign_open();'
  end;
  guarded:=replace(definition,anchor,anchor||insert_text||E'\n');
  execute guarded;
 end loop;
end;
$gate$;

-- Caller holds exclusive global lock (or migration has quiesced workers).
-- Disable legacy authorizations; invalidate stale publication and push reviews.
-- Never change opt-ins, mailing address, transactional mail/push, or published receipts.
create function private.communication_clear_campaign_authorizations()
returns void language plpgsql security definer set search_path='' as $$
begin
 update private.communication_in_app_publication_control set armed_owner=null,armed_session=null,armed_preview=null,expires_at=null where singleton;
 if not found then raise exception 'publication_control_unavailable';end if;
 update private.communication_branded_owner_control set owner_id=null,session_id=null,expires_at=null,footer_hash=null where singleton;
 if not found then raise exception 'branded_control_unavailable';end if;
 update private.communication_external_control set enabled=false where singleton;
 if not found then raise exception 'external_control_unavailable';end if;
 update private.communication_in_app_pilot_control set enabled=false where singleton;
 if not found then raise exception 'pilot_control_unavailable';end if;
 update private.communication_test_control set enabled=false,updated_at=clock_timestamp() where singleton;
 if not found then raise exception 'test_control_unavailable';end if;
 -- Explicit predicates cover every valid preview (id is NOT NULL) while
 -- retaining Supabase's safety check for DELETE without WHERE.
 delete from private.communication_in_app_publication_previews where id is not null;
 delete from private.communication_push_reviews where id is not null;
 -- Claimed/attempting rows are intentionally not altered; existing result
 -- recording functions must remain callable to reconcile provider outcomes.
 update private.communication_external_tests set status='blocked',finished_at=clock_timestamp() where status='reserved';
 update private.communication_branded_owner_attempts set status='blocked',finished_at=clock_timestamp() where status='reserved';
end;
$$;
revoke all on function private.communication_clear_campaign_authorizations() from public,anon,authenticated,service_role;

create function public.communication_global_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare c private.communication_global_control%rowtype;
begin
 perform private.communication_live_owner_session();
 select * into c from private.communication_global_control where singleton;
 if not found then raise exception 'global_control_unavailable';end if;
 return jsonb_build_object('paused',c.paused,'generation',c.generation,'changed_at',c.changed_at,
 'production_email_enabled',false,'production_push_enabled',false);
end;
$$;

create function public.communication_global_set_paused(p_paused boolean,p_expected_generation uuid,p_confirm boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.communication_global_control%rowtype; actor uuid;
begin
 perform private.communication_live_owner_session();
 actor:=auth.uid();
 if p_paused is null or p_confirm is distinct from true then raise exception 'explicit_confirmation_required' using errcode='22023';end if;
 select * into c from private.communication_global_control where singleton for update;
 if not found then raise exception 'global_control_unavailable';end if;
 -- Emergency pause is safe even from a stale screen. Resume must match
 -- the exact observed generation and a currently paused state.
 if not p_paused and (not c.paused or p_expected_generation is distinct from c.generation) then
  -- A stale operator confirmation is not a transient serialization failure.
  raise exception 'refresh_global_control_required' using errcode='22023';end if;
 if c.paused is distinct from p_paused then
  perform private.communication_clear_campaign_authorizations();
  update private.communication_global_control set paused=p_paused,generation=gen_random_uuid(),changed_at=clock_timestamp()
   where singleton returning * into c;
  insert into private.communication_audit_events
   (actor_id,actor_kind,campaign_owner_id,draft_id,revision,channel,event_type,outcome,source_id)
  values(actor,'authenticated_context',actor,null,null,'control',
   case when p_paused then 'campaign_paused' else 'campaign_resumed' end,'recorded',c.generation);
 end if;
 return jsonb_build_object('paused',c.paused,'generation',c.generation,'changed_at',c.changed_at,
 'production_email_enabled',false,'production_push_enabled',false);
end;
$$;
revoke all on function public.communication_global_status(),public.communication_global_set_paused(boolean,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.communication_global_status(),public.communication_global_set_paused(boolean,uuid,boolean) to authenticated;
-- Initial installation is paused and invalidates outstanding authorizations.
select private.communication_clear_campaign_authorizations();
commit;
