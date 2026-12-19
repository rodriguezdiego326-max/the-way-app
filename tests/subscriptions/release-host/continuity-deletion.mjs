// Compile the pinned procedure body without installing a function. Only
// missing relations are redirected. Temporary tables model key predicates,
// not the absent tables' foreign keys, grants, policies or triggers.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {deletionBody,deletionTables} from './deletion-catalog.mjs';

const absent={
 accountability_relationships:['profile_id'],church_admin_claims:['profile_id'],
 church_memberships:['profile_id'],circle_check_ins:['user_id','profile_id'],
 circle_invitations:['invited_by_profile_id'],circle_members:['profile_id'],
 encouragements:['user_id'],group_discussions:['user_id','profile_id'],
 prayer_acknowledgements:['user_id','profile_id'],shared_prayers:['profile_id'],
 shared_reflections:['profile_id'],shared_scripture_studies:['user_id'],
 theological_concern_reports:['user_id']
};
const temp=[...Object.keys(absent),'account_deletion_audit'];
export function compile(){
 assert.equal(createHash('sha256').update(deletionBody).digest('hex'),
  '7abc0c51ff0db45b51b67096927672a7706fe33486e1de8a689fd9c97712e2ab');
 assert.equal(deletionTables.length,59);
 assert.ok(temp.length===14&&temp.every(t=>deletionTables.includes(t)));
 const setup=[],verify=[];
 // A separate test row for each side of each OR catches partial erasure.
 for(const [name,keys] of Object.entries(absent)){
  const predicate=keys.map(k=>k+' = p_user_id').join(' OR ');
  assert.ok(deletionBody.includes('DELETE FROM public.'+name+' WHERE '+predicate+';'));
  const table='pg_temp.'+name;
  setup.push('create temporary table '+table+' ('+keys.map(k=>k+' uuid').join(',')+') on commit drop;');
  for(const key of keys)setup.push('insert into '+table+' ('+key+') values (target_id),(peer_id);');
  verify.push('(select count(*)='+keys.length+' and '+keys.map(k=>
   'count(*) filter(where '+k+'=peer_id)=1 and count('+k+')=1').join(' and ')+' from '+table+')');
 }
 const body=deletionBody.replace(/public\.(\w+)/g,(whole,key)=>temp.includes(key)?'pg_temp.'+key:whole);
 assert.deepEqual([...new Set([...body.matchAll(/public\.(\w+)/g)].map(m=>m[1]))].sort(),deletionTables.filter(t=>!temp.includes(t)));
 const names=temp.map(t=>"'"+t+"'").join(',');
 const block=`do $continuity$
 declare
  target_id uuid:=current_setting('solapath.fixture_id')::uuid;
  peer_id uuid:=current_setting('solapath.fixture_peer')::uuid;
  p_user_id uuid:=target_id;
  p_app_version text:='unknown';
 begin
  if peer_id is null or target_id is null or peer_id=target_id or
    exists(select from pg_class where relnamespace='public'::regnamespace and relname in (${names}))
    or to_regprocedure('public.delete_account_data(uuid,text)') is not null
    then raise exception 'review staging schema'; end if;
  ${setup.join('\n  ')}
  create temporary table pg_temp.account_deletion_audit (
   event text not null, app_version text not null,
   constraint continuity_audit_check check(current_setting('solapath.fail_audit')='no')
  ) on commit drop;
  ${body}
  if not ((select count(*)=1 and bool_and(event='account_deletion' and app_version='unknown')
    from pg_temp.account_deletion_audit) and
    ${verify.join(' and\n    ')}) then raise exception 'temporary cleanup mismatch'; end if;
 end; $continuity$;`;
 assert.equal(block.match(/on commit drop;/g).length,14);
 return block;
}
