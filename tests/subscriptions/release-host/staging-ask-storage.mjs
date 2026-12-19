// The command-line entry point emits a read-only Staging V2 report only.
// The schema rehearsal below is for the disposable integration test.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {prepareLogs} from './ask-log-fixture.mjs';
import {assembleAsk} from './staging-ask-assembly.mjs';
const report=name=>sqlStatements(readFileSync(new URL(name+'.sql',import.meta.url),'utf8'))[2].text.replace(/;$/,'');
const base=assembleAsk('forward');
const fingerprint=base.match(/if \((select encode[^\n]+)\) is distinct from '([a-f0-9]{64})'/);
const idle=base.match(/if (billing_candidate\.release_enabled\(\) is not false[\s\S]+?)\n then raise exception 'controls or queues not idle'/);
if(!fingerprint||!idle||!idle[1].includes('customer_sandbox_window'))throw Error('missing baseline guards');
const dependencies=`
with service as (${report('ask-service-readiness')}),
 foundation as (${report('ask-readiness')}),
 readers as (${report('ask-allowance-readiness')})
select
 ((${fingerprint[1]}) is not distinct from '${fingerprint[2]}') as staging_match,
 not (${idle[1]}) as controls_idle,
 (select count(*)=11 and bool_and(result='matched') from foundation) as ask_match,
 (select count(*)=2 and bool_and(result='matched') from readers) as readers_match,
 exists(select from pg_roles where rolname='service_role' and rolbypassrls) as service_authority,
 (select count(*)=2 and bool_and(result='catalog_match') from service where component in ('consent','request guard')) as prerequisites,
 (select count(*) from service where component in ('audit','usage','citations') and result='missing') as missing,
 (select count(*) from service where component in ('audit','usage','citations') and result='catalog_match') as matched`;
export const preflight='begin read only;\nset local search_path=pg_catalog;\n'+dependencies+';\nrollback;\n';
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(preflight);

// No text bodies, free-form notes, accounts, licenses or seed rows are
// introduced in the three citation relations. Content approval stays separate.
export const metadata=`
create table public.library_authors(id text primary key,name text not null);
create table public.library_sources(
 id text primary key check(id ~ '^[A-Za-z0-9_-]{1,80}$'),title text not null,source_type text not null,
 authority_level integer not null,author_id text references public.library_authors(id),
 chapter text,section text,verified boolean not null default false,content_status text not null,
 public_domain boolean not null default false,copyright_status text not null,license_type text not null);
create table public.source_chunks(
 id uuid primary key default gen_random_uuid(),source_id text not null references public.library_sources(id),
 verified boolean not null default false,doctrine_tags text[] not null);
create index ask_source_lookup on public.source_chunks(source_id) where verified;
alter table public.library_authors enable row level security;
alter table public.library_sources enable row level security;
alter table public.source_chunks enable row level security;
revoke all on public.library_authors,public.library_sources,public.source_chunks from public,anon,authenticated,service_role;
grant select(id,name) on public.library_authors to service_role;
grant select(id,title,source_type,authority_level,author_id,chapter,section,verified,content_status,
 public_domain,copyright_status,license_type) on public.library_sources to service_role;
grant select(source_id,verified,doctrine_tags) on public.source_chunks to service_role;`;
export function logDefinitions(){
 const logs=[];
 prepareLogs(query=>logs.push(query.replace('set search_path=public;','').replace('CREATE TABLE ','CREATE TABLE public.')));
 if(logs.length!==2)throw Error('expected two log tables');
 return logs.join('\n');
}
export function disposableStorageTrial(){
 const check=(before)=>`
 if not exists(select from (${dependencies}) d where staging_match and controls_idle and ask_match
  and readers_match and service_authority and prerequisites
  and missing=${before?5:0} and matched=${before?0:5})
 then raise exception 'unexpected Ask storage state'; end if;`;
 return `do $trial$
 declare prior text:=current_setting('search_path');
 begin
 if current_setting('solapath.fixture',true) is distinct from 'disposable-ask-storage'
 or (${fingerprint[1]}) is not distinct from '${fingerprint[2]}'
 then raise exception 'disposable database required'; end if;
 perform set_config('search_path','pg_catalog',true);
 ${check(true)}
 ${logDefinitions()}
 ${metadata}
 ${check(false)}
 perform set_config('search_path',prior,true);
 end $trial$;`;
}
