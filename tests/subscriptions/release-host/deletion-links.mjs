// Companion to deletion-catalog.mjs. Inspect metadata only, never customer rows.
import {deletionBody,deletionTables} from './deletion-catalog.mjs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

// Use only the hash-pinned routine. Its simple predicates and its few
// multi-field statements have different dependencies.
const fields=new Map();
for(const [,table,column] of deletionBody.matchAll(/DELETE FROM public\.(\w+) WHERE (\w+) = p_user_id/g)){
 fields.set(table,[column]);
}
for(const [table,columns] of Object.entries({
 account_deletion_audit:'event app_version',
 ai_usage_log:'user_id session_id',
 catechism_progress:'user_id family_profile_id',
 church_profiles:'user_id source',
 circle_check_ins:'user_id profile_id',
 family_account_memberships:'id profile_id family_profile_id role joined_at',
 family_profiles:'id profile_id updated_at',
 group_discussions:'user_id profile_id',
 prayer_acknowledgements:'user_id profile_id'
}))fields.set(table,columns.split(' '));
assert.deepEqual([...fields.keys()].sort(),deletionTables);
const values=[...fields].flatMap(([table,columns])=>columns.map(name=>{
 assert.match(table,/^[a-z_]+$/);
 assert.match(name,/^[a-z_]+$/);
 const type=['identifier','session_id','role','source','event','app_version'].includes(name)
  ?'text':name.endsWith('_at')?'timestamptz':'uuid';
 return "('"+table+"','"+name+"','"+type+"')";
})).join(',\n');

// These links govern the order of the cleanup. Check both ends,
// including whether a household must be reassigned before profile removal.
export const query=`begin read only;
set local search_path=pg_catalog;
with required(rel,col,kind) as (values ${values}),
columns_checked as (
 select rel||'.'||col as item,case
  when c.oid is null then 'table_absent'
  when a.attnum is null then 'column_absent'
  when a.atttypid<>to_regtype(kind) then 'review_type'
  else 'matched' end as state
 from required r left join pg_class c on c.relname=r.rel and c.relnamespace='public'::regnamespace
 left join pg_attribute a on a.attrelid=c.oid and a.attname=r.col and a.attnum>0 and not a.attisdropped
),links(child,col,parent,action) as (values
 ('public.profiles','id','auth.users','c'),
 ('public.ask_conversations','user_id','auth.users','c'),
 ('public.ask_messages','user_id','auth.users','c'),
 ('public.ask_messages','conversation_id','public.ask_conversations','c'),
 ('public.ask_messages','conversation_id,user_id','public.ask_conversations','c'),
 ('public.memories','user_id','auth.users','c'),
 ('public.rate_limit_buckets','profile_id','public.profiles','c'),
 ('billing_candidate.daily_usage','account_id','auth.users','c'),
 ('billing_candidate.family_seats','purchaser_id','public.profiles','c'),
 ('billing_candidate.family_seats','recipient_id','public.profiles','c'),
 ('public.family_profiles','profile_id','public.profiles','r'),
 ('public.family_account_memberships','profile_id','public.profiles','c'),
 ('public.family_account_memberships','family_profile_id','public.family_profiles','c'),
 ('public.family_prayers','family_profile_id','public.family_profiles','c'),
 ('public.family_members','family_profile_id','public.family_profiles','c'),
 ('public.family_walks','family_profile_id','public.family_profiles','c')
),edges as (
 select child||'.'||col as item,case when (
  select count(*)=1 and bool_and(f.convalidated and f.confdeltype::text=l.action
     and f.confrelid=to_regclass(l.parent) and (select string_agg(p.attname,',' order by pos) from unnest(f.confkey) with ordinality as o(n,pos)
      join pg_attribute p on p.attrelid=f.confrelid and p.attnum=o.n)=
      case when l.col='conversation_id,user_id' then 'id,user_id' else 'id' end)
  from pg_constraint f
  where f.contype='f' and f.conrelid=to_regclass(l.child) and
    (select string_agg(a.attname,',' order by pos) from unnest(f.conkey) with ordinality as o(n,pos)
     join pg_attribute a on a.attrelid=f.conrelid and a.attnum=o.n)=l.col
 ) then 'matched' else 'review_link' end as state from links l
),results as (
 select 'field' as category,* from columns_checked union all select 'link',* from edges
)
select category,state,count(*) as total,
 array_agg(item order by item) filter(where state<>'matched') as differences
from results group by category,state order by 1,2;
rollback;
`;

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)process.stdout.write(query);
