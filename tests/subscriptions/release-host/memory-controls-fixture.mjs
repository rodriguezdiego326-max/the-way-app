// Disposable postgres only. No hosted entry point. Model the candidate
// permissions against the same active-session reader as the export test.
const condition='(user_id = ( SELECT private.staging_export_actor() AS staging_export_actor))';
function verify(installed){
 return `
do $memory$
declare
 t oid:='public.memories'::regclass;
 installed boolean:=${installed};
begin
 if current_setting('solapath.fixture',true) is distinct from 'disposable-memory-v1'
    or coalesce(current_setting('solapath.staging_project',true),'') <> ''
 then raise exception 'disposable_only'; end if;
 if not exists(select from pg_class where oid=t and relkind='r' and relrowsecurity)
 or not exists(select from pg_proc where oid='private.staging_export_actor()'::regprocedure
   and proowner='postgres'::regrole and prosecdef and provolatile='s' and proconfig=array['search_path=""']
   and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='f9651e35283d46b7896c3190065d1435d698608c2b161ace2db4f1efe7220ed9'
   and has_function_privilege('authenticated',oid,'EXECUTE')
   and not has_function_privilege('anon',oid,'EXECUTE'))
 or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE')
 or has_table_privilege('anon',t,'DELETE,TRUNCATE')
 or not has_table_privilege('authenticated',t,'SELECT')
 or has_any_column_privilege('authenticated',t,'INSERT')
 or has_table_privilege('authenticated',t,'UPDATE,TRUNCATE')
 or has_table_privilege('authenticated',t,'DELETE')<>installed
 or exists(select from pg_attribute where attrelid=t and attnum>0 and not attisdropped and
    has_column_privilege('authenticated',t,attnum,'UPDATE')<>(installed and attname='active'))
 then raise exception 'memory_access_drift'; end if;
 if (select count(*) from pg_policy where polrelid=t)<>(case when installed then 3 else 1 end)
 or exists(select from pg_policy where polrelid=t and (
   not polpermissive or polroles<>array['authenticated'::regrole::oid]
   or pg_get_expr(polqual,t) is distinct from '${condition}'
   or pg_get_expr(polwithcheck,t) is distinct from (case when polcmd='w' then '${condition}' end)
   or not ((polcmd='r' and polname='a17_select_memories')
     or (installed and polcmd='w' and polname='local_active_only')
     or (installed and polcmd='d' and polname='local_delete_only'))))
 then raise exception 'memory_policy_drift'; end if;
end $memory$;
`;
}
export const localPurpose="set local solapath.fixture='disposable-memory-v1';";
export function memoryControls(action){
 if(!['install','remove'].includes(action))throw Error('unknown action');
 const install=action==='install';
 return "set local search_path=pg_catalog; lock table public.memories in share row exclusive mode;"+
  verify(!install)+(install?`
 create policy local_active_only on public.memories for update to authenticated
 using (user_id=(select private.staging_export_actor())) with check (user_id=(select private.staging_export_actor()));
 create policy local_delete_only on public.memories for delete to authenticated using (user_id=(select private.staging_export_actor()));
 grant update(active), delete on public.memories to authenticated;`:`
 revoke update(active), delete on public.memories from authenticated;
 drop policy local_active_only on public.memories;
 drop policy local_delete_only on public.memories;`)+verify(install);
}
