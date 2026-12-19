// Restrict existing profile policies. No grant, role, account, checkout,
// session or token changes. Print SQL for the identified Staging V2 only.
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {assembleAsk} from './staging-ask-assembly.mjs';

import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

const read=name=>sqlStatements(readFileSync(new URL(name,import.meta.url),'utf8'))[2].text.replace(/;$/,'');
const report=read('privacy-write-readiness.sql');
const base=assembleAsk('forward');
const start=base.indexOf(" perform set_config('search_path'");
const stop=base.indexOf(" if not exists(select from pg_proc where oid='public.get_app_admin_role()");
assert.ok(start>0&&stop>start);
const guard=base.slice(start,stop);
assert.ok(guard.includes('unexpected staging fingerprint')&&guard.includes('controls or queues not idle'));
const name='staging_profile_active_session_v1';
const policy=`create policy ${name} on public.profiles as restrictive for all to authenticated
 using (id=(select private.staging_export_actor()))
 with check (id=(select private.staging_export_actor()));`;
assert.match(policy,/^\s*create policy staging_profile_active_session_v1 on public\.profiles as restrictive for all to authenticated\s+using \(id=\(select private\.staging_export_actor\(\)\)\)\s+with check \(id=\(select private\.staging_export_actor\(\)\)\);\s*$/);
const check=installed=>`
 if (select count(*) from pg_policy where polrelid='public.profiles'::regclass and not polpermissive)<>${installed?1:0}
 or exists(select from pg_policy where polrelid='public.profiles'::regclass and polname='${name}') is distinct from ${installed}
 or not (select count(*)=2 and bool_and(next_check='${installed?'test_signed_in':'review_profile_session'}')
  from (${report}) p where relation='profiles' and operation='UPDATE')
 then raise exception 'profile conditions changed'; end if;`;
export function profileChange(direction){
 assert.ok(['forward','rollback'].includes(direction));
 const enable=direction==='forward';
 return `do $profile$
declare previous_path text:=current_setting('search_path'); previous_timeout text:=current_setting('lock_timeout');
begin
${guard}
 if not (select count(*)=22 and bool_and(result='matched') from (${read('family-readiness.sql')}) f)
 or not (select count(*)=11 and bool_and(result='matched') from (${read('ask-readiness.sql')}) a)
 then raise exception 'session functions require review'; end if;
 lock table public.profiles in access exclusive mode nowait;
 if (select count(*) from pg_policy where polrelid='public.profiles'::regclass and polpermissive)<>4
 or not (select count(distinct polcmd)=4 and bool_and(polroles=array['authenticated'::regrole::oid]
    and case when polcmd in ('r','w','d') then pg_get_expr(polqual,polrelid) is not distinct from '(auth.uid() = id)' else polqual is null end
    and case when polcmd in ('a','w') then pg_get_expr(polwithcheck,polrelid) is not distinct from '(auth.uid() = id)' else polwithcheck is null end)
    from pg_policy where polrelid='public.profiles'::regclass and polpermissive and polcmd in ('r','w','a','d'))
 then raise exception 'unexpected profile policies'; end if;
${check(!enable)}
${enable?policy:'drop policy '+name+' on public.profiles;'}
${check(enable)}
 perform set_config('lock_timeout',previous_timeout,true);
 perform set_config('search_path',previous_path,true);
end;
$profile$;\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(profileChange(process.argv[2]));
