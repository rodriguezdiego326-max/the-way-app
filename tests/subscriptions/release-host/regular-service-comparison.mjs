// Read-only summary. Return categories and totals, never messages,
// object paths, account identifiers or the body of any hosted function.
import {createHash} from 'node:crypto';
import {deletionBody} from './deletion-catalog.mjs';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const hash=s=>createHash('sha256').update(s).digest('hex');
const raw=hash(deletionBody);
assert.equal(raw,'7abc0c51ff0db45b51b67096927672a7706fe33486e1de8a689fd9c97712e2ab');
// This exact pinned SQL body has no multiline strings. Compare ONLY
// against the known alternate spelling. Never generalize SQL equivalence.
const unindented=hash(deletionBody.replace(/^ +/gm,''));
assert.equal(unindented,'1eebf9efd5efedf26dca03175834b80e85e6126d238308b77d4b19efbc04d218');
const inputs=readFileSync(new URL('ask-ownership-preflight.sql',import.meta.url),'utf8').trim().split(';');
assert.equal(inputs.length,6);
assert.equal(inputs[4].trim(),'rollback');
assert.match(inputs[3].trim(),/^select\b/);
export const comparison=`begin read only;
set local search_path=pg_catalog;
set local statement_timeout='4s';
with routine as (
 select encode(sha256(convert_to(prosrc,'UTF8')),'hex') as digest,
   prokind='f' and prosecdef and prorettype='void'::regtype and proowner='postgres'::regrole
   and proconfig=array['search_path=public']
   and not has_function_privilege('anon',oid,'execute')
   and not has_function_privilege('authenticated',oid,'execute')
   and has_function_privilege('service_role',oid,'execute') as expected_properties
 from pg_proc where oid=to_regprocedure('public.delete_account_data(uuid,text)')
), ownership as (${inputs[3]})
select statement_timestamp() checked_at,case
 when digest is null then 'absent'
 when expected_properties is not true then 'review_properties'
 when digest='${raw}' then 'exact_definition'
 when digest='${unindented}' then 'known_indentation_only'
 else 'review_definition' end as closure,
 to_regnamespace('billing_candidate') is not null as candidate_ledger,
 exists(select from pg_attribute where attrelid=to_regclass('public.rate_limit_buckets')
   and attname='profile_id' and not attisdropped) as rate_profile_column,
 (select format_type(atttypid,atttypmod) from pg_attribute where attrelid=to_regclass('public.rate_limit_buckets')
   and attname='tokens' and not attisdropped) as rate_precision,
 o.*,(select count(*) from storage.buckets) as buckets,
 (select count(*) from storage.objects where bucket_id='help-media') as help_files,
 (select count(*) from storage.objects where bucket_id='sermon-transcription-temp') as temp_files,
 (select count(*) from storage.objects where bucket_id is null or bucket_id not in ('help-media','sermon-transcription-temp')) as other_files
from ownership o left join routine on true;
rollback;
`;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(comparison);
