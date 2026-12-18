// Disposable test databases only. Historical seed packets, their manifests,
// deployment guards and the hosted launcher stay byte-for-byte unchanged.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Require exactly one application hook, including disabled hooks in the count.
// A name alone cannot establish what a trigger does or who is allowed to run it.
export const reviewedFamilyTrigger=`(
 select count(*)=1 and count(*) filter(where
  t.tgrelid='public.family_account_memberships'::regclass
  and t.tgname='billing_retire_membership_seats' and t.tgenabled='O'
  and t.tgtype=25 and t.tgnargs=0 and t.tgqual is null and t.tgconstraint=0
  and t.tgoldtable is null and t.tgnewtable is null and cardinality(t.tgattr)=4
  and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
    where a.attrelid=t.tgrelid and a.attnum=any(t.tgattr) and not a.attisdropped)
   =array['family_profile_id','id','profile_id','role']
  and p.oid=to_regprocedure('billing_candidate.retire_membership_seats()')
  and p.prorettype='trigger'::regtype and p.prosecdef and p.provolatile='v'
  and p.proowner='postgres'::regrole and p.proconfig=array['search_path=""']
  and p.prolang=(select oid from pg_language where lanname='plpgsql')
  and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='d43e793202ee0a072a50f36ce5fbb0e9791ce6df2aa1f3c6eec02af6c4cff27f'
  and not exists(select from unnest(array['anon','authenticated','service_role']) r
   where has_function_privilege(r,p.oid,'execute'))
 )=1 from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_proc p on p.oid=t.tgfoid
 where not t.tgisinternal and (c.relnamespace in ('public'::regnamespace,'private'::regnamespace,'billing_candidate'::regnamespace)
 or t.tgrelid='auth.users'::regclass)
)`;

const normalize=s=>s.replace(/\s+/g,' ').toLowerCase();
const exportGuard=`EXISTS(SELECT FROM pg_trigger WHERE NOT tgisinternal
 AND (tgrelid='auth.users'::regclass OR tgrelid IN (SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','billing_candidate'))))`;
const deletionGuard=`exists (select from pg_trigger t join pg_class c on c.oid=t.tgrelid
 where not t.tgisinternal and (c.relnamespace in ('public'::regnamespace,'private'::regnamespace,'billing_candidate'::regnamespace)
 or t.tgrelid='auth.users'::regclass))`;
function adapt(sql,expected,count){
 let changes=0;
 const result=sql.replace(/exists\s*\(select from pg_trigger[^;]+?(?=\s+then raise exception|\s+then\s*\n\s*raise exception|\s+or to_regclass)/gi,found=>{
  assert.equal(normalize(found),normalize(expected));
  changes++;
  return 'not '+reviewedFamilyTrigger;
 });
 assert.equal(changes,count);
 return result;
}
export function exportTrial(packet){
 return {body:adapt(packet.body,exportGuard,2),verify:adapt(packet.verifySql,exportGuard,1)};
}
export function deletionTrial(){
 const read=name=>readFileSync(new URL('../'+name+'.sql',import.meta.url),'utf8');
 return {prepare:adapt(read('staging-deletion/prepare'),deletionGuard,1),
  rollback:adapt(read('staging-deletion-rollback'),deletionGuard,1)};
}
