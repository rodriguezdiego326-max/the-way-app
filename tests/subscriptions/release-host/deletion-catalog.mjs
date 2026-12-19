// Read-only comparison against the exact relation set used by the offline
// deletion assembler. Never replay that empty-database installer on Staging.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const lock=readFileSync(new URL('../deletion-extension-source.json',import.meta.url));
assert.equal(createHash('sha256').update(lock).digest('hex'),'d04562391b9c632f2ab7d5d7f1f63294768e84cd2533d139c780d032eb3e5923');
const {tables,sources}=JSON.parse(lock);
const direct=['profiles','family_profiles','family_account_memberships',
 ...tables.filter(name=>!['church_groups','circles'].includes(name))].sort();
const related=['church_groups','circles','church_live_translation_settings'];
// Detect changes in the referenced routine separately from the manifest.
const [filename,digest]=sources.find(([name])=>name==='20261115193033_build148_shared_family_accounts.sql');
const migration=readFileSync(new URL('../../../supabase/migrations/'+filename,import.meta.url),'utf8');
assert.equal(createHash('sha256').update(migration).digest('hex'),digest);
const declaration=migration.split('CREATE OR REPLACE FUNCTION public.delete_account_data(');
assert.equal(declaration.length,2);
const parts=declaration[1].split('$function$');
assert.equal(parts.length,3);
const body=parts[1];
export {body as deletionBody,direct as deletionTables};
const hash=createHash('sha256').update(body).digest('hex');
const refs=[...new Set([...body.matchAll(/public\.(\w+)/g)].map(m=>m[1]))].sort();
assert.equal(refs.length,59);
assert.deepEqual(direct,refs);
const values=[...direct,...related].map(name=>{
 assert.match(name,/^[a-z_]+$/);
 return "('"+name+"',"+direct.includes(name)+")";
}).join(',\n');
export const query=`begin read only;
set local search_path=pg_catalog;
with expected(relation,direct) as (values ${values}),
inventory as (
 select e.*,case when c.oid is null then 'absent'
   when c.relkind not in ('r','p') or not c.relrowsecurity then 'review_table'
   else 'present' end state
 from expected e left join pg_class c on c.relname=e.relation and c.relnamespace='public'::regnamespace
), target as (select to_regprocedure('public.delete_account_data(uuid,text)') as routine),
access as (
 select case when routine is null then 'absent'
   when has_function_privilege('anon',routine,'EXECUTE')
     or has_function_privilege('authenticated',routine,'EXECUTE')
     or not has_function_privilege('service_role',routine,'EXECUTE') then 'review_permissions'
   when not exists(select from pg_proc p where p.oid=routine
     and p.prokind='f' and p.prosecdef and p.prorettype='void'::regtype
     and p.proowner='postgres'::regrole and p.proconfig=array['search_path=public']
     and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='${hash}') then 'review_definition'
   else 'definition_match_only' end rpc from target
)
select statement_timestamp() checked_at,direct,count(*) expected,
 count(*) filter(where state='present') present_with_rls,
 array_agg(relation order by relation) filter(where state='absent') missing,
 array_agg(relation order by relation) filter(where state='review_table') review,
 (select rpc from access) deletion_function
from inventory group by direct order by direct desc;
rollback;
`;

// Customer-only variant. After the paired cutover, even the service must
// call the session-aware route. Keep the original grant check for Staging.
const oldGrant="or not has_function_privilege('service_role',routine,'EXECUTE')";
assert.equal(query.split(oldGrant).length,2);
export const sessionCatalog=query.replace(oldGrant,"or has_function_privilege('service_role',routine,'EXECUTE')");

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(query);
