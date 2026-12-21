-- Paired candidate only: install with reviewed session.sql and Memory route.
-- The caller must be bound by the authenticated Data API JWT; no caller
-- identifier, service credential, quota mutation or private content returned.
-- Do not deploy separately on a customer host or run on production.
create function private.memory_retrieval_allowed_v1()
returns boolean language plpgsql stable security definer set search_path='' as $permission$
declare actor uuid := auth.uid();
begin
 if actor is null then return false; end if;
 if private.billing_require_active_actor() is distinct from actor then return false; end if;
 return exists(select from public.profiles p where p.id=actor
   and p.memory_enabled is true and p.ai_processing_consent is true
   and p.ai_processing_consent_version='2026-11-05-v1');
exception when insufficient_privilege then return false;
end;
$permission$;
revoke all on function private.memory_retrieval_allowed_v1() from public,anon,authenticated,service_role;
grant execute on function private.memory_retrieval_allowed_v1() to authenticated;
create function public.my_memory_retrieval_allowed_v1()
returns boolean language sql stable security invoker set search_path='' as $permission$
 select private.memory_retrieval_allowed_v1()
$permission$;
revoke all on function public.my_memory_retrieval_allowed_v1() from public,anon,authenticated,service_role;
grant execute on function public.my_memory_retrieval_allowed_v1() to authenticated;
