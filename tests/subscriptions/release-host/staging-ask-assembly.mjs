// Offline generator. Emit one guarded SQL block, never connect to a service.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

const source=(file,hash)=>{
 const raw=readFileSync(new URL(file,import.meta.url),'utf8');
 if(createHash('sha256').update(raw).digest('hex')!==hash)throw Error('unreviewed source '+file);
 return sqlStatements(raw).map(statement=>statement.text);
};
const select=(statements,...starts)=>starts.map(prefix=>{
 const matches=statements.filter(stmt=>stmt.toLowerCase().startsWith(prefix));
 if(matches.length!==1)throw Error('expected one '+prefix);
 return matches[0];
});
const dir='../../../supabase/migrations/';
const grantSource=source(dir+'20261127222022_translation_measurement_and_grants.sql','14bc8c6b3eab29d163c3a115fd05dfe65c494b7d6ee12857694d5b0c308308ee');
const preview=source(dir+'20261201004905_membership_preview_status.sql','a950224e8db3ee8e331c40f67b2685eb78bd676fafa61f9a60ab40492dcdc22a');
const hardening=source(dir+'20261204051947_harden_owner_overrides_and_record_associations.sql','8cbf30d79820664548dc28411534e86ad609d41e14c2c67d6c9c8cdc234067c1');
const usage=source('usage-family-api.sql','568eb314f2e0d30acebafff13822a8b7308ab1c4fd971eaf85f0c770c4c24e63');
const session=source('ask-session.sql','4c1c6bdf40aa725ec7c82f7dc0d1c8f6e5d233e0ee48e0beb7546a2cc34d4028');
const inspect=source('ask-readiness.sql','143619a485ada7dbdf14f383b37dcf65403b9c22f53083dd16a3cf4875dd2e7e')[2].replace(/;$/,'');
const self='private.membership_preview_status(),public.get_my_membership_preview_status()';
const old='billing_candidate.reserve_ask(uuid,boolean,boolean,boolean),public.billing_reserve_ask(uuid,boolean,boolean,boolean)';
const lockedTable='private.complimentary_access';

function install(){
 // No translation module, grant administration, audit jobs, counters or plan seeds.
 const [personal]=select(hardening,'create or replace function private.membership_preview_status()');
 return [
  ...select(grantSource,'create table private.complimentary_access (','create unique index complimentary_profile_scope',
   'create unique index complimentary_church_scope','alter table private.complimentary_access enable'),
  'revoke all on table '+lockedTable+' from public,anon,authenticated,service_role;',
  ...select(grantSource,'create function public.resolve_complimentary_access(','revoke all on function public.resolve_complimentary_access(',
   'grant execute on function public.resolve_complimentary_access('),
  personal.replace(/^create or replace function/i,'create function'),
  ...select(preview,'create function public.get_my_membership_preview_status()'),
  'revoke all on function '+self+' from public,anon,authenticated,service_role;',
  'grant execute on function '+self+' to authenticated;',
  ...select(usage,'create function billing_candidate.checkout_ask_limits()','create function public.billing_checkout_ask_limits()',
   'revoke all on function billing_candidate.checkout_ask_limits()', 'grant execute on function billing_candidate.checkout_ask_limits()'),
  ...session
 ];
}
function restore(){
 return [
  ...['public.billing_reserve_session_ask(uuid,uuid,boolean,boolean)','billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean)',
   'public.billing_checkout_ask_limits()','billing_candidate.checkout_ask_limits()','public.get_my_membership_preview_status()',
   'private.membership_preview_status()','public.resolve_complimentary_access(uuid,uuid,text)'].map(name=>'drop function '+name+' restrict;'),
  'grant execute on function '+old+' to service_role;',
  'drop table '+lockedTable+' restrict;'
 ];
}

const check=(before)=>`
 select count(*),count(*) filter(where result is distinct from ${before?`case
  when routine in ('billing_candidate.check_active_session','public.billing_check_active_session') then 'matched'
  when routine in ('billing_candidate.reserve_ask','public.billing_reserve_ask') then 'review_service'
  else 'missing' end`:"'matched'"}) into total,bad from (${inspect}) checks;
 if total<>11 or bad<>0 then raise exception 'unexpected Ask ${before?'baseline':'candidate'}'; end if;
 ${before?`if to_regclass('private.complimentary_access') is not null then raise exception 'grant table already present'; end if;`:`
 lock table private.complimentary_access in access exclusive mode nowait;
 if not exists(select from pg_class where oid='private.complimentary_access'::regclass and relkind='r' and relrowsecurity)
 or row_security_active('private.complimentary_access'::regclass)
 or exists(select from pg_policy where polrelid='private.complimentary_access'::regclass)
 or exists(select from unnest(array['anon','authenticated','service_role']) r
    where has_table_privilege(r,'private.complimentary_access','select,insert,update,delete,truncate,references,trigger')
       or has_any_column_privilege(r,'private.complimentary_access','select,insert,update,references'))
 or exists(select from private.complimentary_access)
 then raise exception 'grant table must be private and empty'; end if;`}`;

export function assembleAsk(direction){
 if(!['forward','rollback'].includes(direction))throw Error('expected forward or rollback');
 const forward=direction==='forward';
 const edits=(forward?install():restore()).map(stmt=>{
  if(stmt.includes('$ask$')||stmt.includes('$ddl$'))throw Error('delimiter');
  return 'execute $ddl$'+stmt+'$ddl$;';
 }).join('\n ');
 return `-- Staging V2 only. No checkout, provider activation, worker actions or grant rows.
do $ask$
declare total integer; bad integer;
 previous_path text:=current_setting('search_path'); previous_timeout text:=current_setting('lock_timeout');
begin
 perform set_config('search_path','pg_catalog',true);
 perform set_config('lock_timeout','2s',true);
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'ledger alignment busy'; end if;
 lock table billing_candidate.purchase_binding_config,billing_candidate.grace_config,
  billing_candidate.feature_enforcement_config,billing_candidate.customer_sandbox_window,
  billing_candidate.refresh_jobs,billing_candidate.notification_inbox in share mode nowait;
 if billing_candidate.release_enabled() is not false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is not false
 or (select enabled from billing_candidate.grace_config where singleton) is not false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued'))
 then raise exception 'controls or queues not idle'; end if;
 if not exists(select from pg_proc where oid='public.get_app_admin_role()'::regprocedure
    and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='5d3a37e5bcd77963adad8f604679ce84e4d02863a1b1034106dfd8dab17ebc32'
    and prosecdef and proconfig=array['search_path=""'] and not has_function_privilege('anon',oid,'execute'))
 or not has_schema_privilege('authenticated','private','usage')
 or has_schema_privilege('anon','private','usage')
 or has_schema_privilege('authenticated','billing_candidate','usage')
 then raise exception 'unexpected preview authority'; end if;
 ${check(forward)}
 ${edits}
 ${check(!forward)}
 perform set_config('search_path',previous_path,true);
 perform set_config('lock_timeout',previous_timeout,true);
end;
$ask$;\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(assembleAsk(process.argv[2]));
