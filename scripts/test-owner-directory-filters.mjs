import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const db=new PGlite(); let passed=0;
await db.exec(`CREATE SCHEMA auth; CREATE SCHEMA private;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,created_at timestamptz);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,display_name text,app_language text,onboarding_completed boolean);
CREATE TABLE private.complimentary_access(profile_id uuid,church_id uuid,scope text,active boolean);
CREATE FUNCTION public.owner_portal_access() RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN IF current_setting('test.owner',true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'owner_required'; END IF;
IF current_setting('test.aal',true) IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'mfa_required'; END IF; RETURN '{}'::jsonb; END $$;
INSERT INTO auth.users SELECT ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'user'||i||'@example.test', '2026-12-01'::timestamptz FROM generate_series(1,105) i;
INSERT INTO public.profiles SELECT id,'Member '||email,'en',true FROM auth.users WHERE email<>'user4@example.test';
UPDATE public.profiles SET display_name='Literal %_\\ name',onboarding_completed=false WHERE id='00000000-0000-0000-0000-000000000001';
UPDATE auth.users SET created_at='2026-11-30 23:59:59+00' WHERE email='user2@example.test';
UPDATE auth.users SET created_at='2026-12-02 00:00:00+00' WHERE email='user3@example.test';
INSERT INTO private.complimentary_access VALUES
('00000000-0000-0000-0000-000000000001',NULL,'subscription',true),
('00000000-0000-0000-0000-000000000001',NULL,'subscription',true),
('00000000-0000-0000-0000-000000000001',NULL,'translation',true),
('00000000-0000-0000-0000-000000000002',NULL,'full',true),
('00000000-0000-0000-0000-000000000003',NULL,'full',false),
(NULL,'00000000-0000-0000-0000-000000000004','full',true);
`);
await db.exec(await fs.readFile(new URL('../docs/owner-list-users-filtered.sql',import.meta.url),'utf8'));
async function query(args={}){const pairs=Object.entries(args);return (await db.query('SELECT * FROM public.owner_list_users_filtered('+pairs.map(([k],i)=>k+' => $'+(i+1)).join(',')+')',pairs.map(([,v])=>v))).rows;}
async function check(name,fn){await fn();passed++;console.log('PASS '+name);}
await check('gate precedes invalid input',async()=>{await assert.rejects(query({p_complimentary:'bad'}),/owner_required/);});
await db.exec("SET test.owner='yes';");
await check('owner without MFA denied',async()=>{await assert.rejects(query(),/mfa_required/);});
await db.exec("SET test.aal='aal2';");
await check('unfiltered count and default limit',async()=>{const r=await query();assert.equal(r.length,25);assert.equal(Number(r[0].total_count),105);});
await check('limit cap',async()=>assert.equal((await query({p_limit:1000})).length,100));
await check('minimum limit and offset clamp',async()=>assert.deepEqual(await query({p_limit:0,p_offset:-5}),await query({p_limit:1,p_offset:0})));
await check('missing profile is not completed',async()=>{const r=await query({p_onboarding_completed:false});assert.equal(r.length,2);assert.ok(r.some(x=>x.email==='user4@example.test'));});
await check('any deduplicates personal grants',async()=>{const r=await query({p_complimentary:'any'});assert.equal(r.length,2);assert.deepEqual(r.find(x=>x.email==='user1@example.test').complimentary_scopes,['subscription','translation']);});
await check('none excludes church and inactive grants from personal status',async()=>{const r=await query({p_complimentary:'none',p_limit:100});assert.equal(Number(r[0].total_count),103);assert.ok(r.some(x=>x.email==='user3@example.test'));});
await check('exact scope does not infer full',async()=>{assert.equal((await query({p_complimentary:'subscription'})).length,1);assert.equal((await query({p_complimentary:'full'}))[0].email,'user2@example.test');});
await check('UTC date boundaries',async()=>{const r=await query({p_created_from:'2026-12-01T00:00:00Z',p_created_before:'2026-12-02T00:00:00Z'});assert.equal(Number(r[0].total_count),103);assert.ok(r.every(x=>!['user2@example.test','user3@example.test'].includes(x.email)));});
await check('combined criteria and literal wildcard',async()=>{const r=await query({p_search:' %_ ',p_onboarding_completed:false,p_complimentary:'subscription',p_created_from:'2026-12-01T00:00:00Z',p_created_before:'2026-12-02T00:00:00Z'});assert.equal(r.length,1);assert.equal(Number(r[0].total_count),1);});
await check('case insensitive email',async()=>assert.equal((await query({p_search:'USER4@EXAMPLE.TEST'})).length,1));
await check('invalid filter rejected',async()=>{await assert.rejects(query({p_complimentary:'paid'}),/invalid_complimentary_filter/);});
await check('reversed or infinite dates rejected',async()=>{await assert.rejects(query({p_created_from:'2026-12-02',p_created_before:'2026-12-01'}),/invalid_creation_date_range/);await assert.rejects(query({p_created_from:'infinity'}),/invalid_creation_date_range/);});
await check('deterministic pagination no overlaps',async()=>{const a=await query({p_limit:25});const b=await query({p_limit:25,p_offset:25});assert.equal(new Set([...a,...b].map(x=>x.user_id)).size,50);assert.deepEqual(a,await query({p_limit:25}));});
await check('empty later page no fabricated count row',async()=>assert.deepEqual(await query({p_offset:999}),[]));
await check('permissions',async()=>{const r=await db.query("SELECT has_function_privilege('anon','public.owner_list_users_filtered(text,boolean,timestamptz,timestamptz,text,integer,integer)','execute') AS anon,has_function_privilege('authenticated','public.owner_list_users_filtered(text,boolean,timestamptz,timestamptz,text,integer,integer)','execute') AS authenticated");assert.deepEqual(r.rows[0],{anon:false,authenticated:true});});
console.log(passed+' PASS / 0 FAIL; isolated synthetic database; gate stub, no live session.');
await db.close();
