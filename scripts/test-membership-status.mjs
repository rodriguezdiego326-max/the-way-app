import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
await db.exec(`create role anon; create role authenticated; create role service_role;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
grant usage on schema auth,private,public to anon,authenticated,service_role;
create table public.profiles(id uuid primary key);
create table public.church_profiles(id uuid primary key,name text not null,city text,canonical_church_id uuid);
create table private.app_admins(profile_id uuid,role text,active boolean);
create table private.complimentary_access(profile_id uuid,church_id uuid,scope text,active boolean);
create function private.require_app_owner() returns void language plpgsql security definer set search_path='' as $$
begin if not exists(select 1 from private.app_admins where profile_id=auth.uid() and role='APP_OWNER' and active) then raise exception 'app_owner_required'; end if; end; $$;
revoke all on function private.require_app_owner() from public,anon,authenticated;
create function public.resolve_complimentary_access(p_profile_id uuid,p_church_id uuid,p_scope text)
returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from private.complimentary_access g where p_scope in ('subscription','translation','full') and g.active and (g.scope=p_scope or g.scope='full')
and ((p_church_id is null and g.profile_id=p_profile_id) or (p_church_id is not null and g.church_id=p_church_id))); $$;
revoke all on function public.resolve_complimentary_access(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.resolve_complimentary_access(uuid,uuid,text) to service_role;`);

await db.exec(`create function private.is_app_owner() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from private.app_admins where profile_id=auth.uid() and role='APP_OWNER' and active)$$;`);
await db.exec(readFileSync('supabase/migrations/20261201004905_membership_preview_status.sql','utf8'));
const asRole = async (role,uid,sql)=>{
 await db.exec(`set role ${role}`); await db.query("select set_config('test.uid',$1,false)",[uid || '']);
 try{return await db.query(sql);}finally{await db.exec('reset role');}
};
const status=async uid=>(await asRole('authenticated',uid,'select get_my_membership_preview_status() s')).rows[0].s;
test('self-only access status isolates scope, church grants, other users and revoked grants',async()=>{
 await db.query("insert into private.complimentary_access values($1,null,'subscription',true),($2,null,'translation',true),($3,null,'full',false),(null,$4,'full',true)",[id(1),id(2),id(3),id(4)]);
 assert.deepEqual(await status(id(1)),{owner:false,subscription:true,translation:false});
 assert.deepEqual(await status(id(2)),{owner:false,subscription:false,translation:true});
 for(const n of [3,4,5]) assert.deepEqual(await status(id(n)),{owner:false,subscription:false,translation:false});
 await db.query("insert into private.complimentary_access values($1,null,'full',true)",[id(5)]);
 assert.deepEqual(await status(id(5)),{owner:false,subscription:true,translation:true});
});
test('only active owner reports owner access; callers cannot read private grants',async()=>{
 await db.query("insert into private.app_admins values($1,'APP_OWNER',true),($2,'APP_OWNER',false),($3,'APP_ADMIN',true)",[id(6),id(7),id(8)]);
 assert.equal((await status(id(6))).owner,true);
 for(const n of [7,8]) assert.equal((await status(id(n))).owner,false);
 await assert.rejects(asRole('authenticated',id(6),'select * from private.complimentary_access'),/permission denied/);
 await assert.rejects(asRole('anon',id(6),'select get_my_membership_preview_status()'),/permission denied/);
 await assert.rejects(status(null),/not_authenticated/);
});
