// Emits reviewed, empty Staging V2 storage only. No provider, fixture rows,
// credentials, account changes, commercial cache, endpoint or content.
import {pathToFileURL} from 'node:url';
import {assembleAsk} from './staging-ask-assembly.mjs';
import {preflight,logDefinitions,metadata} from './staging-ask-storage.mjs';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import assert from 'node:assert/strict';

const checks=sqlStatements(preflight)[2].text.replace(/;$/,'');
const base=assembleAsk('forward');
const start=base.indexOf(" perform set_config('search_path'");
const stop=base.indexOf(" if not exists(select from pg_proc where oid='public.get_app_admin_role()");
assert.ok(start>0&&stop>start);
const guard=base.slice(start,stop);
assert.ok(guard.includes('unexpected staging fingerprint')&&guard.includes('controls or queues not idle'));
const tables=['source_chunks','library_sources','library_authors','audit_trail','ai_usage_log'];
const lock=tables.map(n=>'public.'+n).join(',');
const check=empty=>`
 if not exists(select from (${checks}) d where staging_match and controls_idle and ask_match
    and readers_match and service_authority and prerequisites
    and missing=${empty?5:0} and matched=${empty?0:5})
 then raise exception 'unexpected staging storage state'; end if;`;
const verify=`
 lock table ${lock} in access exclusive mode nowait;
 if exists(select from pg_class c where c.relnamespace='public'::regnamespace
     and c.relname in ('${tables.join("','")}') and (
       c.relowner<>'postgres'::regrole or c.relkind<>'r' or not c.relrowsecurity
       or exists(select from pg_policy where polrelid=c.oid)
       or exists(select from pg_trigger where tgrelid=c.oid and not tgisinternal)
       or exists(select from pg_inherits where inhparent=c.oid or inhrelid=c.oid)
       or exists(select from pg_attribute a where a.attrelid=c.oid and a.attnum>0 and a.attisdropped)
       or exists(select from unnest(array['anon','authenticated']) r
           where has_table_privilege(r,c.oid,'select,insert,update,delete,truncate,references,trigger')
              or has_any_column_privilege(r,c.oid,'select,insert,update,references'))))
   or ${tables.map(n=>'row_security_active(\'public.'+n+'\') or exists(select from public.'+n+')').join('\n   or ')}
 then raise exception 'storage must be isolated and empty'; end if;
 if exists(select from (values ('source_chunks',4),('library_sources',12),('library_authors',2),
     ('audit_trail',12),('ai_usage_log',13)) t(rel,n)
   where (select count(*) from pg_attribute a where a.attrelid=to_regclass('public.'||rel) and a.attnum>0)<>t.n
      or obj_description(to_regclass('public.'||rel),'pg_class') is distinct from 'SOLAPATH Staging V2 Ask empty v1')
 then raise exception 'storage ownership or shape changed'; end if;`;

export function assembleStorage(direction){
 assert.ok(['forward','rollback'].includes(direction));
 const add=direction==='forward';
 const create=`${logDefinitions()}
 ${metadata}
 create index ask_log_delete_user on public.ai_usage_log(user_id);
 create index ask_source_author on public.library_sources(author_id);
 create index ask_chunk_source on public.source_chunks(source_id);
 ${tables.map(t=>"comment on table public."+t+" is 'SOLAPATH Staging V2 Ask empty v1';").join('\n ')}`;
 return `do $storage$
declare previous_path text:=current_setting('search_path'); previous_timeout text:=current_setting('lock_timeout');
begin
${guard}
${check(add)}
${add?create:verify}
${add?verify:'drop table '+lock+' restrict;'}
${check(!add)}
 perform set_config('lock_timeout',previous_timeout,true);
 perform set_config('search_path',previous_path,true);
end;
$storage$;\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(assembleStorage(process.argv[2]));
